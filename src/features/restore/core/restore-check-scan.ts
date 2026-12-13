import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import type {
  CheckCursor,
  ReplacedCheckState,
} from "../../../core/contract/restore-check-contract.ts";
import {
  RESTORE_CHECK_BYTES,
  RESTORE_LINE_BYTES,
} from "../../../core/contract/restore-contract.ts";
import { crc32 } from "../../export/core/crc32.ts";
import { recordTableOf, replacedRecordFiles } from "../../export/core/export-format.ts";
import type { Manifest, Replaced } from "../../export/core/export-format.ts";
import { bytesAt, checkedCrc, entrySpan, spanIn } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipEntry, ZipRegion, ZipSource } from "../../export/core/zip-read.ts";
import { isAbsent } from "./restore-cells.ts";
import type { ReplacedCheck, Stream } from "./restore-check-replaced.ts";
import { completeLines, parsedRow } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { lineVerdict, tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";
import { PagesSpent } from "./restore-replaced.ts";

export interface Env {
  readonly source: Readonly<ZipSource>;
  readonly directory: Readonly<ZipDirectory>;
  readonly manifest: Readonly<Manifest>;
  readonly check: ReplacedCheck | null;
  readonly streams: Readonly<ReadonlyMap<string, Stream>>;
}

interface Scanned {
  readonly spec: TableSpec;
  readonly stream: Stream;
}

export function againStreams(
  directory: Readonly<ZipDirectory>,
  manifest: Readonly<Manifest>,
): Readonly<ReadonlyMap<string, Stream>> {
  return new Map(
    manifest.format === 1
      ? []
      : replacedRecordFiles(manifest.replaced).map(({ folder, table, path }) => [
          `${directory.root}/${path}`,
          { folder, table },
        ]),
  );
}

function scannedOf(env: Readonly<Env>, { name }: Readonly<ZipEntry>): Scanned | undefined {
  const table = recordTableOf(env.directory, name);
  const stream = table === null ? env.streams.get(name) : { table, folder: null };
  const spec = stream === undefined ? undefined : tableSpec(stream.table);

  return spec === undefined || stream === undefined ? undefined : { spec, stream };
}

function openWorkOf(row: Readonly<Row>): number {
  return isAbsent(row[OPEN_WORK_FIELD]) ? 0 : 1;
}

function checkedLine(
  { manifest }: Readonly<Env>,
  spec: Readonly<TableSpec>,
  line: Uint8Array,
  number: number,
): Row {
  const where = `line ${String(number)} of a record file of the table ${spec.name}`;
  const row = parsedRow(line);

  if (row === null || line.length > RESTORE_LINE_BYTES) {
    throw new RestoreRefused("format", `The ${where} is not a record that fits the table`);
  }

  const verdict = lineVerdict(spec, row, manifest.format === 2);

  if (verdict !== "valid") {
    throw new RestoreRefused(verdict, `The ${where} does not match the table`);
  }

  return row;
}

async function checkedLines(
  env: Readonly<Env>,
  { spec, stream }: Readonly<Scanned>,
  lines: ReadonlyArray<Uint8Array>,
  from: number,
): Promise<{ readonly taken: number; readonly open: number }> {
  let open = 0;

  for (const [position, line] of lines.entries()) {
    const row = checkedLine(env, spec, line, from + position + 1);

    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the lines are checked in order, and a line whose page lookup passes the unit's page limit ends the unit before it.
      if (env.check !== null) await env.check.line(stream, row, line);
    } catch (error) {
      if (error instanceof PagesSpent) return { taken: position, open };

      throw error;
    }

    open += stream.folder === null ? openWorkOf(row) : 0;
  }

  return { taken: lines.length, open };
}

async function scanned(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  data: Uint8Array,
  at: Readonly<CheckCursor>,
): Promise<CheckCursor> {
  const final = at.offset + data.length >= entry.size;
  const record = scannedOf(env, entry);

  if (record === undefined) {
    return { ...at, offset: at.offset + data.length, crc: crc32(data, at.crc) };
  }

  const { lines, consumed } = completeLines(data, {
    final,
    limit: Number.POSITIVE_INFINITY,
    bytes: Number.POSITIVE_INFINITY,
  });

  if (consumed === 0 && !final && data.length >= RESTORE_LINE_BYTES) {
    throw new RestoreRefused(
      "format",
      `A line of a record file of the table ${record.spec.name} is too long`,
    );
  }

  const { taken, open } = await checkedLines(env, record, lines, at.line);
  const next = lines[taken];
  const bytes = next === undefined ? consumed : next.byteOffset - data.byteOffset;

  return {
    ...at,
    offset: at.offset + bytes,
    line: at.line + taken,
    open: at.open + open,
    crc: crc32(data.subarray(0, bytes), at.crc),
  };
}

function finished(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  at: Readonly<CheckCursor>,
): CheckCursor {
  checkedCrc(entry, at.crc);

  const record = scannedOf(env, entry);
  const table = record?.stream.folder === null ? record.spec.name : null;

  if (record !== undefined) env.check?.counted(record.stream, at.line);

  const rows = table === null ? at.rows : { ...at.rows, [table]: (at.rows[table] ?? 0) + at.line };

  return { entry: at.entry + 1, offset: 0, line: 0, crc: 0, rows, open: at.open };
}

function dataIn(
  region: Readonly<ZipRegion>,
  entry: Readonly<ZipEntry>,
  offset: number,
): Uint8Array | null {
  const span = spanIn(region, entry, offset);

  return span === null
    ? null
    : region.bytes.subarray(span.start - region.base, span.end - region.base);
}

async function walk(
  env: Readonly<Env>,
  region: Readonly<ZipRegion>,
  start: Readonly<CheckCursor>,
): Promise<CheckCursor> {
  let at = start;

  for (
    let entry = env.directory.entries[at.entry];
    entry !== undefined;
    entry = env.directory.entries[at.entry]
  ) {
    const data = dataIn(region, entry, at.offset);

    if (data === null) break;

    // oxlint-disable-next-line eslint/no-await-in-loop -- the entries are checked in order, and an entry that stops partway ends the unit.
    const step = await scanned(env, entry, data, at);

    if (step.offset < entry.size) {
      at = step;
      break;
    }

    at = finished(env, entry, step);
  }

  return at;
}

export async function advance(env: Readonly<Env>, at: Readonly<CheckCursor>): Promise<CheckCursor> {
  const first = env.directory.entries[at.entry];

  if (first === undefined) return at;

  const base =
    at.offset === 0 ? first.headerOffset : (await entrySpan(env.source, first)).start + at.offset;

  const bytes = await bytesAt(
    env.source,
    base,
    Math.min(RESTORE_CHECK_BYTES, env.directory.offset - base),
  );

  return walk(env, { bytes, base }, at);
}

function sum(counts: ReadonlyArray<number>): number {
  return counts.reduce((total, count) => total + count, 0);
}

function replacedMatch(replaced: Readonly<Replaced>, state: Readonly<ReplacedCheckState>): boolean {
  const { rows, owed, found } = state;
  const keys = new Set([...Object.keys(owed), ...Object.keys(found)]);

  return (
    replaced.records.every(
      ({ folder, table, rows: listed }) => (rows[`${String(folder)}/${table}`] ?? 0) === listed,
    ) &&
    found["items"] === replaced.items &&
    [...keys].every((key) => key === "items" || (owed[key] ?? 0) === (found[key] ?? 0)) &&
    sum(
      Object.entries(owed).flatMap(([key, count]) => (key.startsWith("digests/") ? [count] : [])),
    ) === replaced.digests &&
    state.references === sum(replaced.tasks.map(({ count }) => count)) &&
    state.open === replaced.openItems
  );
}

export function rowsMatch(
  { manifest }: Readonly<Pick<Env, "manifest">>,
  { rows: counted, open, replaced }: Readonly<Pick<CheckCursor, "rows" | "open" | "replaced">>,
): void {
  const same = Object.entries(manifest.tables).every(
    ([table, { rows }]) => (counted[table] ?? 0) === rows,
  );

  if (!same) {
    throw new RestoreRefused(
      "format",
      "The record files of a table hold another number of rows than the manifest says",
    );
  }

  if (open !== (manifest.recordsOpenWork === true ? manifest.openItems : 0)) {
    throw new RestoreRefused(
      "format",
      "The items that record open work are not the number the manifest says",
    );
  }

  if (
    manifest.format === 2 &&
    (replaced === undefined || !replacedMatch(manifest.replaced, replaced))
  ) {
    throw new RestoreRefused(
      "format",
      "The records of the replaced Items do not match the manifest",
    );
  }
}
