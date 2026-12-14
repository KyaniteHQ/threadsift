import {
  END_STREAMS,
  EXPORT_PAGE_ROWS,
  EXPORT_SLICE_BYTES,
  EXPORT_SLICE_ITEMS,
  ITEM_FILES_STREAM,
  resumableTally,
} from "../../../core/contract/export-contract.ts";
import type { ExportTally, PartialItem } from "../../../core/contract/export-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import type { ChunkNaming, ChunkObject } from "./export-chunks.ts";
import { PLAN_STATEMENTS } from "./export-end-slice.ts";
import { caughtUp, endOfSlice, seenIn } from "./export-end.ts";
import type { Seen } from "./export-end.ts";
import { exportRootName } from "./export-format.ts";
import { takeItems } from "./export-items.ts";
import { privatePage } from "./export-private.ts";
import { recordFiles, takenBytes, takenFrom } from "./export-record-files.ts";
import type { Taken } from "./export-record-files.ts";
import { STREAMS, STREAM_LIST, tablePage } from "./export-records.ts";
import type { Published } from "./export-stamp.ts";
import type { ZipFile } from "./zip.ts";

const FIRST_PAGE_ROWS = 20;

const FIRST_END = STREAMS.indexOf(END_STREAMS[0]);

const ITEM_FILES = STREAMS.indexOf(ITEM_FILES_STREAM);

interface Progress extends Seen {
  readonly position: number;
  readonly cursor: number | null;
  readonly bytes: number;
  readonly openItems: number;
  readonly pendingDigests: number;
  readonly pendingPages: number;
  readonly privateRows: number;
  readonly perRow: number;
  readonly taken: ReadonlyArray<Taken>;
  readonly finished: ReadonlyArray<string>;
  readonly itemFiles: ReadonlyArray<ZipFile>;
  readonly itemCount: number;
  readonly partial: PartialItem | null;
  readonly full: boolean;
  readonly statements: number;
}

function resumedCursor(tally: Readonly<ExportTally>, position: number, cursor: number) {
  const taken = tally.tables[STREAMS[position] ?? ""]?.rows ?? 0;

  return position < ITEM_FILES && taken === 0 ? null : cursor;
}

function streamPosition(stream: string): number | null {
  if (stream === "") return 0;

  const at = STREAMS.indexOf(stream);

  return at === -1 ? null : at;
}

function rowsToRead({ bytes, perRow }: Readonly<Pick<Progress, "bytes" | "perRow">>): number {
  if (perRow === 0) return FIRST_PAGE_ROWS;

  return Math.min(
    EXPORT_PAGE_ROWS,
    Math.max(FIRST_PAGE_ROWS, Math.ceil((EXPORT_SLICE_BYTES - bytes) / perRow) + 1),
  );
}

async function takeRows(db: Database, progress: Readonly<Progress>): Promise<Progress> {
  const table = STREAMS[progress.position] ?? "";
  const read = await tablePage(db, table, {
    after: progress.cursor,
    limit: rowsToRead(progress),
    budget: EXPORT_SLICE_BYTES - progress.bytes,
  });
  const { page, rows: privateRows, full } = privatePage(table, read, progress.privateRows);

  if (page.rows.length === 0 && read.rows.length > 0) return { ...progress, full: true };

  const taken = [takenFrom(table, page.rows)];
  if (page.carried !== null) taken.push(takenFrom(page.carried.table, page.carried.rows));
  const bytes = taken.reduce((sum, part) => sum + takenBytes(part), 0);

  return {
    ...progress,
    ...seenIn(progress, table, page),
    position: page.done ? progress.position + 1 : progress.position,
    cursor: page.done ? null : page.last,
    bytes: progress.bytes + bytes,
    openItems: progress.openItems + page.openItems,
    pendingDigests: progress.pendingDigests + page.pendingDigests,
    pendingPages: progress.pendingPages + page.pendingPages,
    privateRows,
    full,
    perRow: page.done ? 0 : Math.ceil(bytes / page.rows.length),
    statements: progress.statements + 1,
    taken: [...progress.taken, ...taken],
    finished: page.done
      ? [...progress.finished, ...taken.map((part) => part.table)]
      : progress.finished,
  };
}

async function takeItemFiles(
  ports: Readonly<Pick<Ports, "db" | "files">>,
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
    partial: taken.partial,
    full: taken.full,
    statements: progress.statements + 1 + taken.count * PLAN_STATEMENTS,
  };
}

function hasRoom({ position, bytes, itemCount, full }: Readonly<Progress>): boolean {
  return (
    position < FIRST_END && bytes < EXPORT_SLICE_BYTES && itemCount < EXPORT_SLICE_ITEMS && !full
  );
}

async function fill(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  { root, progress }: Readonly<{ root: string; progress: Progress }>,
): Promise<Progress> {
  if (!hasRoom(progress)) return progress;

  const next =
    STREAMS[progress.position] === ITEM_FILES_STREAM
      ? await takeItemFiles(ports, { root, progress })
      : await takeRows(ports.db, progress);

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
    pendingDigests: 0,
    pendingPages: 0,
    privateRows: 0,
    perRow: 0,
    taken: [],
    finished: [],
    itemFiles: [],
    itemCount: 0,
    full: false,
    statements: 0,
    seenItems: [],
    seenDigests: [],
    catalogLast: { topics: null, tags: null },
    unstorable: null,
  };
}

function endOf(progress: Readonly<Progress>) {
  return {
    position: progress.position,
    cursor: progress.cursor ?? 0,
    used: progress.bytes,
    items: progress.itemCount,
    statements: progress.statements,
    seen: { items: progress.seenItems, digests: progress.seenDigests },
  };
}

function countedTally(tally: Readonly<ExportTally>, progress: Readonly<Progress>): ExportTally {
  return {
    ...tally,
    list: STREAM_LIST,
    recordsOpenWork: true,
    openItems: tally.openItems + progress.openItems,
    pendingCounts: [
      (tally.pendingCounts?.[0] ?? 0) + progress.pendingDigests,
      (tally.pendingCounts?.[1] ?? 0) + progress.pendingPages,
    ],
    partial: progress.partial,
    replaced: {
      ...tally.replaced,
      catalogLast: caughtUp(tally.replaced.catalogLast, progress.catalogLast),
      unstorable: tally.replaced.unstorable ?? progress.unstorable,
    },
  };
}

export interface BuiltSlice {
  readonly files: ReadonlyArray<ZipFile>;
  readonly stream: string;
  readonly cursor: number;
  readonly tally: ExportTally;
  readonly finished: boolean;
  readonly objects: ReadonlyArray<ChunkObject>;
  readonly superseded: ReadonlyArray<string>;
  readonly published: Published;
}

export async function buildSlice(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  run: Readonly<Pick<ExportRow, "id" | "createdAt" | "stream" | "cursor" | "tally" | "parts">>,
  naming: Readonly<Pick<ChunkNaming, "job" | "attempt">>,
): Promise<BuiltSlice | null> {
  const root = exportRootName(run.createdAt);
  const before = resumableTally(run);
  const position = streamPosition(run.stream);

  if (before === null || position === null || (before.list !== "" && before.list !== STREAM_LIST)) {
    return null;
  }

  const progress = await fill(ports, {
    root,
    progress: startOf({
      position,
      cursor: resumedCursor(before, position, run.cursor),
      partial: before.partial,
    }),
  });

  const { files, tally } = recordFiles(root, before, progress);

  const counted = countedTally(tally, progress);

  const ended = await endOfSlice(
    ports,
    {
      naming: { exportId: run.id, part: run.parts + 1, ...naming },
      createdAt: run.createdAt,
      root,
      tally: counted,
      ...endOf(progress),
    },
    FIRST_END,
  );

  return {
    files: [...files, ...progress.itemFiles, ...ended.files],
    stream: STREAMS[ended.position] ?? "",
    cursor: ended.cursor,
    tally: { ...counted, replaced: ended.replaced },
    finished: ended.finished,
    objects: ended.objects,
    superseded: ended.superseded,
    published: ended.published,
  };
}
