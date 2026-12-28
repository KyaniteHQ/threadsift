import { z } from "zod";

import type { Instance } from "./instance.ts";
import { columnsOf } from "./planted-row.ts";
import { linesOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export const RowSchema = z.record(z.string(), z.unknown());

type Row = z.infer<typeof RowSchema>;

type Rows = ReadonlyMap<string, Row>;

const LineSchema = z.union([z.array(z.unknown()), RowSchema]);

export const RECORDS = /\/records\/(?<table>\w+)\.\d+\.jsonl$/u;

const keyIn = (instance: Instance, table: string) => {
  const keys = columnsOf(instance, table)
    .filter(({ pk }) => pk > 0)
    .toSorted((one, other) => one.pk - other.pk)
    .map(({ name }) => name);

  return (row: Row) => JSON.stringify(keys.map((column) => row[column]));
};

export function exportedRows(instance: Instance, entries: Entries, table: string): Rows {
  const keyOf = keyIn(instance, table);
  const held = new Map<string, Row>();

  for (const [name, bytes] of entries) {
    if (RECORDS.exec(name)?.groups?.["table"] !== table) continue;

    for (const line of linesOf(bytes)) {
      const change = LineSchema.parse(JSON.parse(line));

      if (Array.isArray(change)) held.delete(JSON.stringify(change));
      else held.set(keyOf(change), change);
    }
  }

  return held;
}

export function rowsNow(instance: Instance, table: string, where = "true"): Rows {
  const keyOf = keyIn(instance, table);

  return new Map(
    instance.database
      .rows(RowSchema, `select * from ${table} where ${where}`)
      .map((row) => [keyOf(row), row]),
  );
}

export function differencesIn(
  table: string,
  {
    inZip,
    stored,
    leftOut,
  }: Readonly<{ inZip: Rows; stored: Rows; leftOut: ReadonlyArray<string> }>,
): ReadonlyArray<string> {
  return [...new Set([...inZip.keys(), ...stored.keys()])].flatMap((key) => {
    const [line, row] = [inZip.get(key), stored.get(key)];

    if (line === undefined) return [`${table} ${key} is not in the zip`];
    if (row === undefined) return [`${table} ${key} is only in the zip`];

    return Object.keys(row).flatMap((column) =>
      leftOut.includes(column) || (line[column] ?? null) === row[column]
        ? []
        : [`${table}.${column} of ${key} is not as in the zip`],
    );
  });
}
