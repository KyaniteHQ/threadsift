import { getTableColumns } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import {
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { heldTable, keyedRow } from "./restore-changes.ts";
import type { Row } from "./restore-lines.ts";
import type { TableSpec } from "./restore-registry.ts";

function varintBytes(value: number): number {
  let bytes = 1;
  for (let rest = value; rest >= 128; rest = Math.floor(rest / 128)) bytes += 1;
  return bytes;
}

function numberBytes(value: number): number {
  if (value === 0 || value === 1) return 0;
  if (!Number.isInteger(value)) return 8;
  const magnitude = value < 0 ? -1 - value : value;
  return [1, 2, 3, 4, 6].find((width) => magnitude < 2 ** (width * 8 - 1)) ?? 8;
}

function recordBytes(values: ReadonlyArray<unknown>): number {
  let header = 0;
  let payload = 0;
  for (const value of values) {
    if (typeof value === "string") {
      const bytes = utf8Length(value);
      payload += bytes;
      header += varintBytes(13 + 2 * bytes);
    } else {
      header += 1;
      if (typeof value === "number") payload += numberBytes(value);
    }
  }
  return payload + header + varintBytes(header + varintBytes(header + 1));
}

function fitsRow(spec: Readonly<TableSpec>, row: Row, limit: number): boolean {
  const columns = Object.values(getTableColumns(spec.table));
  const values = columns.map((column) => {
    const rewrite = spec.rewrites[column.name];
    return rewrite === undefined ? row[column.name] : rewrite.value(row);
  });
  return (
    recordBytes(values) <= limit &&
    recordBytes([row["id"], row[PENDING_PAGE_ADDRESS_FIELD], row[PENDING_PAGE_FIELD]]) <= limit
  );
}

const KEY_ESCAPING_FACTOR = 4;
const MAX_RECORD_OVERHEAD = 1024;

interface RecordSize {
  readonly row: Row | null;
  readonly key: string | null | undefined;
  readonly pass: number | null;
  readonly bytes: number;
  readonly limit: number;
}

export function fitsRecord(spec: Readonly<TableSpec>, record: RecordSize): boolean {
  const { row, pass, bytes, limit } = record;
  if (bytes * KEY_ESCAPING_FACTOR + MAX_RECORD_OVERHEAD <= limit) return true;
  if (row !== null && !fitsRow(spec, row, limit)) return false;
  const key = record.key ?? (row === null ? undefined : keyedRow(spec.name, row)?.key);
  if (key === undefined) return false;
  if (pass !== null && utf8Length(JSON.stringify([[spec.name, key, pass]])) > limit) return false;
  return row !== null && spec.perItemMax !== null
    ? utf8Length(JSON.stringify([[heldTable(spec.name), key, pass ?? 0]])) <= limit
    : utf8Length(JSON.stringify([key])) <= limit;
}
