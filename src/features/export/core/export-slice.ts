import { joinedBytes } from "../../../core/contract/encoding.ts";
import {
  EXPORT_ENTRY_BYTES,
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
import { exportRootName, manifestFile, recordPath } from "./export-format.ts";
import { takeItems } from "./export-items.ts";
import { STREAMS, STREAM_LIST, tablePage } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

const FIRST_PAGE_ROWS = 20;

interface Taken {
  readonly table: string;
  readonly lines: ReadonlyArray<Uint8Array>;
}

interface Progress {
  readonly position: number;
  readonly cursor: number;
  readonly bytes: number;
  readonly openItems: number;
  readonly pendingDigests: boolean;
  readonly pendingPages: boolean;
  readonly perRow: number;
  readonly taken: ReadonlyArray<Taken>;
  readonly finished: ReadonlyArray<string>;
  readonly itemFiles: ReadonlyArray<ZipFile>;
  readonly itemCount: number;
  readonly partial: PartialItem | null;
  readonly full: boolean;
}

function takenFrom(table: string, rows: ReadonlyArray<RecordRow>): Taken {
  return { table, lines: rows.map((row) => TEXT.encode(`${JSON.stringify(row)}\n`)) };
}

function sizeOf({ lines }: Readonly<Taken>): number {
  return lines.reduce((sum, line) => sum + line.length, 0);
}

function entriesOf(lines: ReadonlyArray<Uint8Array>): ReadonlyArray<Uint8Array> {
  const entries: Array<Uint8Array> = [];
  let current: Array<Uint8Array> = [];
  let bytes = 0;

  for (const line of lines) {
    if (bytes > 0 && bytes + line.length > EXPORT_ENTRY_BYTES) {
      entries.push(joinedBytes(current));
      current = [];
      bytes = 0;
    }

    current.push(line);
    bytes += line.length;
  }

  return bytes === 0 ? entries : [...entries, joinedBytes(current)];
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
    const entries = entriesOf(lines);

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

  const page = await tablePage(db, table, {
    after: progress.cursor,
    limit: rowsToRead(progress),
    budget: EXPORT_SLICE_BYTES - progress.bytes,
  });

  const taken = [takenFrom(table, page.rows)];
  if (page.carried !== null) taken.push(takenFrom(page.carried.table, page.carried.rows));
  const bytes = taken.reduce((sum, part) => sum + sizeOf(part), 0);

  return {
    ...progress,
    position: page.done ? progress.position + 1 : progress.position,
    cursor: page.done ? 0 : page.last,
    bytes: progress.bytes + bytes,
    openItems: progress.openItems + page.openItems,
    pendingDigests: progress.pendingDigests || page.pendingDigests,
    pendingPages: progress.pendingPages || page.pendingPages,
    perRow: page.done ? 0 : Math.ceil(bytes / page.rows.length),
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
  };
}

function hasRoom({ position, bytes, itemCount, full }: Readonly<Progress>): boolean {
  return (
    position < STREAMS.length &&
    bytes < EXPORT_SLICE_BYTES &&
    itemCount < EXPORT_SLICE_ITEMS &&
    !full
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
    pendingDigests: false,
    pendingPages: false,
    perRow: 0,
    taken: [],
    finished: [],
    itemFiles: [],
    itemCount: 0,
    full: false,
  };
}

export interface BuiltSlice {
  readonly files: ReadonlyArray<ZipFile>;
  readonly stream: string;
  readonly cursor: number;
  readonly tally: ExportTally;
  readonly finished: boolean;
}

export async function buildSlice(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  run: Readonly<Pick<ExportRow, "createdAt" | "stream" | "cursor" | "tally">>,
): Promise<BuiltSlice | null> {
  const { db } = ports;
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

  const counted = {
    ...tally,
    list: STREAM_LIST,
    recordsOpenWork: true,
    openItems: tally.openItems + progress.openItems,
    pendingDigests: tally.pendingDigests || progress.pendingDigests,
    pendingPages: tally.pendingPages || progress.pendingPages,
    partial: progress.partial,
  };

  const finished = progress.position >= STREAMS.length;

  return {
    files: [
      ...files,
      ...progress.itemFiles,
      ...(finished ? [await manifestFile(db, { createdAt: run.createdAt, tally: counted })] : []),
    ],
    stream: STREAMS[progress.position] ?? "",
    cursor: progress.cursor,
    tally: counted,
    finished,
  };
}
