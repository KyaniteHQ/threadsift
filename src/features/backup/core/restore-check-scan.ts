import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import type { CheckCursor } from "../../../core/contract/restore-check-contract.ts";
import {
  RESTORE_CHECK_BYTES,
  RESTORE_LINE_BYTES,
} from "../../../core/contract/restore-contract.ts";
import { crc32 } from "./crc32.ts";
import { changeLine, heldTable, keyedRow } from "./restore-changes.ts";
import type { ChangedKey } from "./restore-changes.ts";
import { completeLines, parsedRow } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import { streamKey } from "./restore-record-entries.ts";
import type { RecordFile, RecordLayout } from "./restore-record-entries.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { lineVerdict, tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";
import { fitsRecord } from "./restore-row-size.ts";
import { isAbsent } from "./restore-rules.ts";
import type { Release } from "./restore-source.ts";
import { bytesAt, checkedCrc, entrySpan, spanIn } from "./zip-read.ts";
import type { ZipEntry, ZipRegion, ZipSource } from "./zip-read.ts";

export interface Env extends Release {
  readonly rowLimit: number;
  readonly source: Readonly<ZipSource>;
  readonly layout: RecordLayout;
}

interface Scan {
  readonly at: CheckCursor;
  readonly changed: ReadonlyArray<ChangedKey>;
  readonly held: ReadonlyArray<ChangedKey>;
}

interface Scanned {
  readonly rowLimit: number;
  readonly spec: TableSpec;
  readonly stream: RecordFile;
}

function scannedOf(env: Readonly<Env>, entry: Readonly<ZipEntry>): Scanned | undefined {
  const stream = env.layout(entry);
  const spec = stream === null ? undefined : tableSpec(stream.table);

  return spec === undefined || stream === null
    ? undefined
    : { spec, stream, rowLimit: env.rowLimit };
}

function countKey(stream: Readonly<Pick<RecordFile, "table" | "pass">>): string {
  return stream.pass === null ? stream.table : streamKey(stream);
}

function checkedRow(spec: Readonly<TableSpec>, row: Row | null, where: string): Row {
  if (row === null) {
    throw new RestoreRefused("format", `The ${where} is not a record that fits the table`);
  }

  const verdict = lineVerdict(spec, row);

  if (verdict !== "valid") {
    throw new RestoreRefused(verdict, `The ${where} does not match the table`);
  }

  return row;
}

interface Checked {
  readonly open: number;
  readonly changed: ReadonlyArray<ChangedKey>;
  readonly held: ReadonlyArray<ChangedKey>;
}

function heldKey(
  spec: Readonly<TableSpec>,
  key: string | null,
  pass: number,
): ReadonlyArray<ChangedKey> {
  return spec.perItemMax === null || key === null
    ? []
    : [{ table: heldTable(spec.name), key, pass }];
}

function checkedLine(record: Readonly<Scanned>, line: Uint8Array, number: number): Checked {
  const { spec, stream, rowLimit } = record;
  const checkSize = (row: Row | null, key: string | null) => {
    if (!fitsRecord(spec, { row, key, pass: stream.pass, bytes: line.length, limit: rowLimit })) {
      throw new RestoreRefused(
        "format",
        `The row on line ${String(number)} of ${stream.entry.name} exceeds the database limit of ${String(rowLimit)} bytes`,
      );
    }
  };
  const where = `line ${String(number)} of a record file of the table ${spec.name}`;
  const fits = line.length <= RESTORE_LINE_BYTES;

  if (stream.pass === null) {
    const row = checkedRow(spec, fits ? parsedRow(line) : null, where);
    const key = keyedRow(spec.name, row)?.key ?? null;
    checkSize(row, key);

    return {
      open: isAbsent(row[OPEN_WORK_FIELD]) ? 0 : 1,
      changed: [],
      held: heldKey(spec, key, 0),
    };
  }

  const keyed = fits ? changeLine(spec.name, line) : null;

  if (keyed === null) {
    throw new RestoreRefused("format", `The ${where} is not a changed record of the table`);
  }

  if (keyed.row !== null) checkedRow(spec, keyed.row, where);
  checkSize(keyed.row, keyed.key);

  return {
    open: 0,
    changed: [{ table: spec.name, key: keyed.key, pass: stream.pass }],
    held: keyed.row === null ? [] : heldKey(spec, keyed.key, stream.pass),
  };
}

function scanned(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  data: Uint8Array,
  { at, changed, held }: Readonly<Scan>,
): Scan {
  const final = at.offset + data.length >= entry.size;
  const record = scannedOf(env, entry);

  if (record === undefined) {
    return {
      at: { ...at, offset: at.offset + data.length, crc: crc32(data, at.crc) },
      changed,
      held,
    };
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

  const checked = lines.map((line, position) => checkedLine(record, line, at.line + position + 1));

  return {
    at: {
      ...at,
      offset: at.offset + consumed,
      line: at.line + lines.length,
      open: checked.reduce((open, line) => open + line.open, at.open),
      crc: crc32(data.subarray(0, consumed), at.crc),
    },
    changed: [...changed, ...checked.flatMap((line) => line.changed)],
    held: [...held, ...checked.flatMap((line) => line.held)],
  };
}

function finished(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  at: Readonly<CheckCursor>,
): CheckCursor {
  checkedCrc(entry, at.crc);

  const record = scannedOf(env, entry);
  const counted = record === undefined ? null : countKey(record.stream);
  const rows =
    counted === null ? at.rows : { ...at.rows, [counted]: (at.rows[counted] ?? 0) + at.line };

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

function walk(env: Readonly<Env>, region: Readonly<ZipRegion>, start: Readonly<Scan>): Scan {
  let scan = start;

  for (
    let entry = env.directory.entries[scan.at.entry];
    entry !== undefined;
    entry = env.directory.entries[scan.at.entry]
  ) {
    const data = dataIn(region, entry, scan.at.offset);

    if (data === null) break;

    const step = scanned(env, entry, data, scan);

    if (step.at.offset < entry.size) return step;

    scan = { at: finished(env, entry, step.at), changed: step.changed, held: step.held };
  }

  return scan;
}

export async function advance(env: Readonly<Env>, at: Readonly<CheckCursor>): Promise<Scan> {
  const first = env.directory.entries[at.entry];

  if (first === undefined) return { at, changed: [], held: [] };

  const base =
    at.offset === 0 ? first.headerOffset : (await entrySpan(env.source, first)).start + at.offset;

  const bytes = await bytesAt(
    env.source,
    base,
    Math.min(RESTORE_CHECK_BYTES, env.directory.offset - base),
  );

  return walk(env, { bytes, base }, { at, changed: [], held: [] });
}

export function rowsMatch(
  { manifest }: Readonly<Pick<Env, "manifest">>,
  { rows: counted, open }: Readonly<Pick<CheckCursor, "rows" | "open">>,
): void {
  const same =
    Object.entries(manifest.tables).every(([table, { rows }]) => (counted[table] ?? 0) === rows) &&
    manifest.changes.every((records) => counted[countKey(records)] === records.rows);

  if (!same) {
    throw new RestoreRefused(
      "format",
      "The record files of a table hold another number of rows than the manifest says",
    );
  }

  if (open !== manifest.openItems) {
    throw new RestoreRefused(
      "format",
      "The items that record open work are not the number the manifest says",
    );
  }
}
