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
import { exportRootName, recordPath } from "./export-format.ts";
import { takeItems } from "./export-items.ts";
import { privatePage } from "./export-private.ts";
import { STREAMS, STREAM_LIST, recordEntries, tablePage } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import type { Published } from "./export-stamp.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

const FIRST_PAGE_ROWS = 20;

const FIRST_END = STREAMS.indexOf(END_STREAMS[0]);

interface Taken {
  readonly table: string;
  readonly lines: ReadonlyArray<Uint8Array>;
}

interface Progress extends Seen {
  readonly position: number;
  readonly cursor: number;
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

function takenFrom(table: string, rows: ReadonlyArray<RecordRow>): Taken {
  return { table, lines: rows.map((row) => TEXT.encode(`${JSON.stringify(row)}\n`)) };
}

function sizeOf({ lines }: Readonly<Taken>): number {
  return lines.reduce((sum, line) => sum + line.length, 0);
}

function recordFiles(
  root: string,
  tally: Readonly<ExportTally>,
  { taken, finished }: Readonly<Pick<Progress, "taken" | "finished">>,
) {
  const tables = [...new Set([...taken.map(({ table }) => table), ...finished])];
  const counted = { ...tally.tables };
  const files: Array<ZipFile> = [];

  for (const table of tables) {
    const lines = taken.filter((one) => one.table === table).flatMap((one) => one.lines);
    const before = counted[table] ?? { files: 0, rows: 0 };
    const entries = recordEntries(lines);

    const written =
      entries.length === 0 && before.files === 0 && finished.includes(table)
        ? [new Uint8Array(0)]
        : entries;

    written.forEach((bytes, at) => {
      files.push({ name: `${root}/${recordPath(table, before.files + at + 1)}`, bytes });
    });
    counted[table] = { files: before.files + written.length, rows: before.rows + lines.length };
  }

  return { files, tally: { ...tally, tables: counted } };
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
  const bytes = taken.reduce((sum, part) => sum + sizeOf(part), 0);

  return {
    ...progress,
    ...seenIn(progress, table, page),
    position: page.done ? progress.position + 1 : progress.position,
    cursor: page.done ? 0 : page.last,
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
    after: progress.cursor,
    resume: progress.partial,
    limit: EXPORT_SLICE_ITEMS - progress.itemCount,
    used: progress.bytes,
  });

  return {
    ...progress,
    position: taken.done ? progress.position + 1 : progress.position,
    cursor: taken.done ? 0 : taken.last,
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
    catalogLast: { topics: 0, tags: 0 },
    unstorable: null,
  };
}

function endOf(progress: Readonly<Progress>) {
  return {
    position: progress.position,
    cursor: progress.cursor,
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
    progress: startOf({ position, cursor: run.cursor, partial: before.partial }),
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
