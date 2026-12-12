import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import {
  RESTORE_CHECK_BYTES,
  RESTORE_LINE_BYTES,
} from "../../../core/contract/restore-contract.ts";
import type { CheckCursor } from "../../../core/contract/restore-contract.ts";
import { crc32 } from "../../export/core/crc32.ts";
import { recordTableOf } from "../../export/core/export-format.ts";
import type { Manifest } from "../../export/core/export-format.ts";
import { bytesAt, checkedCrc, entrySpan, spanIn } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipEntry, ZipRegion, ZipSource } from "../../export/core/zip-read.ts";
import { isAbsent } from "./restore-cells.ts";
import { completeLines, parsedRow } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { lineVerdict, tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";

export interface Env {
  readonly source: Readonly<ZipSource>;
  readonly directory: Readonly<ZipDirectory>;
  readonly manifest: Readonly<Manifest>;
}

function recordSpec(
  { directory }: Readonly<Env>,
  { name }: Readonly<ZipEntry>,
): TableSpec | undefined {
  const table = recordTableOf(directory, name);

  return table === null ? undefined : tableSpec(table);
}

function openWorkOf(row: Readonly<Row>): number {
  return isAbsent(row[OPEN_WORK_FIELD]) ? 0 : 1;
}

function checkedLine(spec: Readonly<TableSpec>, line: Uint8Array, number: number): number {
  const where = `line ${String(number)} of a record file of the table ${spec.name}`;
  const row = parsedRow(line);

  if (row === null || line.length > RESTORE_LINE_BYTES) {
    throw new RestoreRefused("format", `The ${where} is not a record that fits the table`);
  }

  const verdict = lineVerdict(spec, row);

  if (verdict !== "valid") {
    throw new RestoreRefused(verdict, `The ${where} does not match the table`);
  }

  return openWorkOf(row);
}

function scanned(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  data: Uint8Array,
  at: Readonly<CheckCursor>,
): CheckCursor {
  const final = at.offset + data.length >= entry.size;
  const spec = recordSpec(env, entry);

  if (spec === undefined) {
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
      `A line of a record file of the table ${spec.name} is too long`,
    );
  }

  const open = lines.reduce(
    (count, line, position) => count + checkedLine(spec, line, at.line + position + 1),
    0,
  );

  return {
    ...at,
    offset: at.offset + consumed,
    line: at.line + lines.length,
    open: at.open + open,
    crc: crc32(data.subarray(0, consumed), at.crc),
  };
}

function finished(
  env: Readonly<Env>,
  entry: Readonly<ZipEntry>,
  at: Readonly<CheckCursor>,
): CheckCursor {
  checkedCrc(entry, at.crc);

  const spec = recordSpec(env, entry);

  const rows =
    spec === undefined ? at.rows : { ...at.rows, [spec.name]: (at.rows[spec.name] ?? 0) + at.line };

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

function walk(
  env: Readonly<Env>,
  region: Readonly<ZipRegion>,
  start: Readonly<CheckCursor>,
): CheckCursor {
  let at = start;

  for (
    let entry = env.directory.entries[at.entry];
    entry !== undefined;
    entry = env.directory.entries[at.entry]
  ) {
    const data = dataIn(region, entry, at.offset);

    if (data === null) break;

    const step = scanned(env, entry, data, at);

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

export function rowsMatch(
  { manifest }: Readonly<Env>,
  { rows: counted, open }: Readonly<Pick<CheckCursor, "rows" | "open">>,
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
}
