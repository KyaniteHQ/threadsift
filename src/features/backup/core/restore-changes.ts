import { and, eq, gt, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { RESTORE_BIND_BYTES } from "../../../core/contract/restore-contract.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { restoreChanges } from "../../../core/schema/schema.ts";
import { rowKeyColumns } from "./library-changes.ts";
import { RowSchema, parsedJsonBytes, parsedRow } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import type { RecordStream } from "./restore-record-entries.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";
import { namesTheOneRow } from "./restore-rows.ts";

const RowKeySchema = z
  .array(z.union([z.string(), z.number().int()]))
  .min(1)
  .readonly();

const ChangeLineSchema = z.union([
  RowKeySchema.transform((key) => ({ key, row: null })),
  RowSchema.transform((row) => ({ key: null, row })),
]);

export interface ChangedKey {
  readonly table: string;
  readonly key: string;
  readonly pass: number;
}

interface KeyedLine {
  readonly key: string;
  readonly row: Row | null;
}

export function keyedRow(table: string, row: Row): KeyedLine | null {
  const key = RowKeySchema.safeParse(rowKeyColumns(table).map((column) => row[column]));

  return key.success ? { key: JSON.stringify(key.data), row } : null;
}

function deletedKey(table: string, key: z.infer<typeof RowKeySchema>): string | null {
  const spec = tableSpec(table);
  const columns = rowKeyColumns(table);

  if (spec === undefined || key.length !== columns.length) return null;

  const specs = new Map(spec.columns.map((column) => [column.name, column]));
  const named: Row = Object.fromEntries(columns.map((name, at) => [name, key[at]]));
  const fits =
    columns.every((name) => specs.get(name)?.holds(named[name]) === true) &&
    (spec.singleton === null || namesTheOneRow(named));

  return fits ? JSON.stringify(key) : null;
}

export function changeLine(table: string, line: Uint8Array): KeyedLine | null {
  const parsed = parsedJsonBytes(ChangeLineSchema, line);

  if (parsed === null) return null;
  if (parsed.key === null) return keyedRow(table, parsed.row);

  const key = deletedKey(table, parsed.key);

  return key === null ? null : { key, row: null };
}

function ordinaryLine(table: string, line: Uint8Array): KeyedLine | null {
  const row = parsedRow(line);

  return row === null ? null : keyedRow(table, row);
}

function boundLists(values: ReadonlyArray<string>): ReadonlyArray<string> {
  const lists: Array<Array<string>> = [];
  let bytes = RESTORE_BIND_BYTES;

  for (const value of values) {
    const size = utf8Length(value) + 1;

    if (bytes + size > RESTORE_BIND_BYTES) {
      lists.push([]);
      bytes = 1;
    }

    lists.at(-1)?.push(value);
    bytes += size;
  }

  return lists.map((list) => `[${list.join(",")}]`);
}

function cell(at: number) {
  return sql.raw(`json_extract(value, '$[${String(at)}]')`);
}

export function changeWrites(db: Database, changed: ReadonlyArray<ChangedKey>): JobWrites {
  const last = new Map<string, ChangedKey>();

  for (const change of changed) {
    const at = `${change.table} ${change.key}`;

    const earlier = last.get(at);

    if (earlier === undefined || earlier.pass < change.pass) last.set(at, change);
  }

  return boundLists(
    Array.from(last.values(), ({ table, key, pass }) => JSON.stringify([table, key, pass])),
  ).map((list) =>
    db
      .insert(restoreChanges)
      .select(
        db
          .select({
            tableName: sql<string>`${cell(0)}`.as("table_name"),
            rowKey: sql<string>`${cell(1)}`.as("row_key"),
            pass: sql<number>`${cell(2)}`.as("pass"),
          })
          .from(sql`json_each(${list})`)
          .where(sql`true`),
      )
      .onConflictDoUpdate({
        target: [restoreChanges.tableName, restoreChanges.rowKey],
        set: { pass: sql`max(${restoreChanges.pass}, excluded.pass)` },
      }),
  );
}

export const heldTable = (table: string): string => `${table}:held`;

async function itemOverLimit(db: Database, table: string, max: number): Promise<boolean> {
  const held = alias(restoreChanges, "held");
  const later = alias(restoreChanges, "later");
  const item = sql`json_extract(${held.rowKey}, '$[0]')`;

  const over = await db
    .select({ item })
    .from(held)
    .where(
      and(
        eq(held.tableName, heldTable(table)),
        notExists(
          db
            .select({ one: sql`1` })
            .from(later)
            .where(
              and(
                eq(later.tableName, table),
                eq(later.rowKey, held.rowKey),
                gt(later.pass, held.pass),
              ),
            ),
        ),
      ),
    )
    .groupBy(item)
    .having(sql`count(*) > ${max}`)
    .limit(1);

  return over.length > 0;
}

const LIMITED_TABLES = RESTORE_TABLES.flatMap((name) => {
  const max = tableSpec(name)?.perItemMax ?? null;

  return max === null ? [] : [{ name, max }];
});

export async function tablesOverItemLimit(db: Database): Promise<string | undefined> {
  const over = await Promise.all(
    LIMITED_TABLES.map(async ({ name, max }) =>
      (await itemOverLimit(db, name, max)) ? [name] : [],
    ),
  );

  return over.flat()[0];
}

async function lastPasses(
  db: Database,
  table: string,
  keys: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, number>> {
  const found = await Promise.all(
    boundLists(keys.map((key) => JSON.stringify(key))).map((list) =>
      db
        .select({ key: restoreChanges.rowKey, pass: restoreChanges.pass })
        .from(restoreChanges)
        .where(
          and(
            eq(restoreChanges.tableName, table),
            sql`${restoreChanges.rowKey} in (select value from json_each(${list}))`,
          ),
        ),
    ),
  );

  return new Map(found.flat().map(({ key, pass }) => [key, pass]));
}

export async function survivingRows(
  db: Database,
  { table, pass }: Readonly<RecordStream>,
  lines: ReadonlyArray<Uint8Array>,
): Promise<ReadonlyArray<Row>> {
  const read = lines.map((line) => {
    const keyed = pass === null ? ordinaryLine(table, line) : changeLine(table, line);

    if (keyed === null) throw new Error("A record line is no longer a record");

    return keyed;
  });
  const passes = await lastPasses(
    db,
    table,
    read.map(({ key }) => key),
  );

  return read.flatMap(({ key, row }) => {
    const last = passes.get(key);
    const survives = pass === null ? last === undefined : last === pass;

    return row !== null && survives ? [row] : [];
  });
}
