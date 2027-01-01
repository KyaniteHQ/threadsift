import {
  CHANGES_STREAM,
  EXPORT_PAGE_ROWS,
  EXPORT_SLICE_BYTES,
  EXPORT_SLICE_ITEMS,
  ITEM_FILES_STREAM,
  NO_STORED_FILES,
  tallyOf,
} from "../../../core/contract/export-contract.ts";
import type {
  ExportTally,
  PartialItem,
  StoredFiles,
} from "../../../core/contract/export-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { changesOfSlice } from "./export-changes.ts";
import { exportRootName } from "./export-format.ts";
import { ITEM_CALLS, takeItems } from "./export-items.ts";
import { firstPages, tablePage } from "./export-pages.ts";
import type { TablePage } from "./export-pages.ts";
import { recordFiles, takenBytes, takenFrom } from "./export-record-files.ts";
import type { Taken } from "./export-record-files.ts";
import { STREAMS } from "./export-records.ts";
import { refuseEmptyStore, withStoredFiles } from "./export-stored-files.ts";
import type { ZipFile } from "./zip.ts";

const FIRST_PAGE_ROWS = 20;

const TABLES_AHEAD = 12;

const AHEAD_BYTES = 256 * 1024;

const CHANGES = STREAMS.indexOf(CHANGES_STREAM);

const ITEM_FILES = STREAMS.indexOf(ITEM_FILES_STREAM);

interface Progress {
  readonly position: number;
  readonly cursor: number | null;
  readonly bytes: number;
  readonly openItems: number;
  readonly perRow: number;
  readonly taken: ReadonlyArray<Taken>;
  readonly finished: ReadonlyArray<string>;
  readonly itemFiles: ReadonlyArray<ZipFile>;
  readonly itemCount: number;
  readonly stored: StoredFiles;
  readonly partial: PartialItem | null;
  readonly full: boolean;
  readonly calls: number;
  readonly ahead: ReadonlyMap<string, TablePage>;
}

function resumedCursor(tally: Readonly<ExportTally>, position: number, cursor: number) {
  const taken = tally.tables[STREAMS[position] ?? ""]?.rows ?? 0;

  return position < ITEM_FILES && taken === 0 ? null : cursor;
}

function streamPosition(stream: string): number {
  if (stream === "") return 0;

  const at = STREAMS.indexOf(stream);

  if (at === -1) throw new Error(`The Export stopped in ${stream}, which is no stream`);

  return at;
}

function rowsToRead({ bytes, perRow }: Readonly<Pick<Progress, "bytes" | "perRow">>): number {
  if (perRow === 0) return FIRST_PAGE_ROWS;

  return Math.min(
    EXPORT_PAGE_ROWS,
    Math.max(FIRST_PAGE_ROWS, Math.ceil((EXPORT_SLICE_BYTES - bytes) / perRow) + 1),
  );
}

async function readAhead(db: Database, progress: Readonly<Progress>): Promise<Progress> {
  const { position, cursor, bytes, ahead } = progress;
  const room = bytes + AHEAD_BYTES <= EXPORT_SLICE_BYTES;

  if (cursor !== null || !room || ahead.has(STREAMS[position] ?? "")) return progress;

  return {
    ...progress,
    calls: progress.calls + 1,
    ahead: await firstPages(
      db,
      STREAMS.slice(position, Math.min(position + TABLES_AHEAD, ITEM_FILES)),
      { limit: FIRST_PAGE_ROWS, budget: AHEAD_BYTES },
    ),
  };
}

async function takeRows(
  { db, config }: Pick<Ports, "db" | "config">,
  before: Readonly<Progress>,
): Promise<Progress> {
  const table = STREAMS[before.position] ?? "";
  const progress = await readAhead(db, before);
  const held = progress.cursor === null ? progress.ahead.get(table) : undefined;
  const page =
    held ??
    (await tablePage(db, table, {
      after: progress.cursor,
      limit: rowsToRead(progress),
      budget: EXPORT_SLICE_BYTES - progress.bytes,
    }));
  const taken = takenFrom(table, page.rows, config.restoreRowLimit);
  const bytes = takenBytes(taken);

  return {
    ...progress,
    position: page.done ? progress.position + 1 : progress.position,
    cursor: page.done ? null : page.last,
    bytes: progress.bytes + bytes,
    openItems: progress.openItems + page.openItems,
    perRow: page.done ? 0 : Math.ceil(bytes / page.rows.length),
    calls: progress.calls + (held === undefined ? 1 : 0),
    taken: [...progress.taken, taken],
    finished: page.done ? [...progress.finished, table] : progress.finished,
  };
}

async function takeItemFiles(
  ports: Readonly<Pick<Ports, "db" | "files" | "config">>,
  { root, progress }: Readonly<{ root: string; progress: Progress }>,
): Promise<Progress> {
  const taken = await takeItems(ports, {
    root,
    after: progress.cursor ?? 0,
    resume: progress.partial,
    limit: EXPORT_SLICE_ITEMS - progress.itemCount,
    used: progress.bytes,
  });

  return {
    ...progress,
    position: taken.done ? progress.position + 1 : progress.position,
    cursor: taken.done ? null : taken.last,
    bytes: taken.usedBytes,
    itemFiles: [...progress.itemFiles, ...taken.files],
    itemCount: progress.itemCount + taken.count,
    stored: withStoredFiles(progress.stored, taken.stored),
    partial: taken.partial,
    full: taken.full,
    calls: progress.calls + 1 + taken.count * ITEM_CALLS,
  };
}

function hasRoom({ position, bytes, itemCount, full }: Readonly<Progress>): boolean {
  return (
    position < CHANGES && bytes < EXPORT_SLICE_BYTES && itemCount < EXPORT_SLICE_ITEMS && !full
  );
}

async function fill(
  ports: Readonly<Pick<Ports, "db" | "files" | "config">>,
  { root, progress }: Readonly<{ root: string; progress: Progress }>,
): Promise<Progress> {
  if (!hasRoom(progress)) return progress;

  const next =
    STREAMS[progress.position] === ITEM_FILES_STREAM
      ? await takeItemFiles(ports, { root, progress })
      : await takeRows(ports, progress);

  return fill(ports, { root, progress: next });
}

function startOf({
  position,
  cursor,
  partial,
}: Readonly<Pick<Progress, "position" | "cursor" | "partial">>): Progress {
  return {
    position,
    cursor,
    partial,
    bytes: 0,
    openItems: 0,
    perRow: 0,
    taken: [],
    finished: [],
    itemFiles: [],
    itemCount: 0,
    stored: NO_STORED_FILES,
    full: false,
    calls: 0,
    ahead: new Map(),
  };
}

function countedTally(tally: Readonly<ExportTally>, progress: Readonly<Progress>): ExportTally {
  return {
    ...tally,
    openItems: tally.openItems + progress.openItems,
    partial: progress.partial,
    stored: withStoredFiles(tally.stored, progress.stored),
  };
}

export interface BuiltSlice {
  readonly files: ReadonlyArray<ZipFile>;
  readonly stream: string;
  readonly cursor: number;
  readonly tally: ExportTally;
  readonly finished: boolean;
  readonly quietAfter: number | null;
}

function unfinishedSlice(
  files: ReadonlyArray<ZipFile>,
  tally: ExportTally,
  { position, cursor }: Readonly<Pick<Progress, "position" | "cursor">>,
): BuiltSlice {
  return {
    files,
    stream: STREAMS[position] ?? "",
    cursor: cursor ?? 0,
    tally,
    finished: false,
    quietAfter: null,
  };
}

type SlicedRun = Pick<ExportRow, "createdAt" | "stream" | "cursor" | "tally" | "changesFrom">;

export async function buildSlice(
  ports: Readonly<Pick<Ports, "db" | "files" | "config">>,
  run: Readonly<SlicedRun>,
): Promise<BuiltSlice> {
  const root = exportRootName(run.createdAt);
  const before = tallyOf(run);
  const position = streamPosition(run.stream);

  const progress = await fill(ports, {
    root,
    progress: startOf({
      position,
      cursor: resumedCursor(before, position, run.cursor),
      partial: before.partial,
    }),
  });
  const recorded = recordFiles(root, before, progress);
  const tally = countedTally(recorded.tally, progress);
  const files = [...recorded.files, ...progress.itemFiles];

  if (progress.position < CHANGES) return unfinishedSlice(files, tally, progress);

  const ended = await changesOfSlice(ports, {
    root,
    createdAt: run.createdAt,
    changesFrom: run.changesFrom,
    tally,
    spent: { used: progress.bytes, calls: progress.calls },
  });

  if (ended.quietAfter !== null) refuseEmptyStore(ended.stored);

  return {
    files: [...files, ...ended.files],
    stream: CHANGES_STREAM,
    cursor: 0,
    tally: {
      ...tally,
      changes: ended.changes,
      unfinished: ended.unfinished,
      refused: ended.refused,
      stored: ended.stored,
    },
    finished: ended.quietAfter !== null,
    quietAfter: ended.quietAfter,
  };
}
