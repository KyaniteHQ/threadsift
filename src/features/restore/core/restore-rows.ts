import { and, getTableColumns, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import {
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { RESTORE_BIND_BYTES } from "../../../core/contract/restore-contract.ts";
import { pagesRestored } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Extract } from "../../../core/kernel/restore-rewrites.ts";
import { items, topics } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import type { Row } from "./restore-lines.ts";
import { tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";

const ROW = sql.raw("r");

interface Source {
  readonly from: SQL;
  readonly get: Extract;
}

function pathOf(column: string): SQL {
  return sql.raw(`'$.${column}'`);
}

function jsonSource(json: string): Source {
  return {
    from: sql`json_each(${json}) as ${ROW}`,
    get: (column) => sql`json_extract(${ROW}.value, ${pathOf(column)})`,
  };
}

function rowSource(row: Readonly<Row>): Source {
  return {
    from: sql`(select 1)`,
    get: (column) => sql`${row[column] ?? null}`,
  };
}

function parentsPresent(spec: Readonly<TableSpec>, { get }: Readonly<Source>): SQL {
  const conditions = spec.parents.map(({ table, columns, parentColumns }) => {
    const matches = columns.map(
      (column, at) =>
        sql`${sql.identifier(table)}.${sql.identifier(parentColumns[at] ?? column)} = ${get(column)}`,
    );

    const absent = columns.map((column) => sql`${get(column)} is null`);

    return sql`(${sql.join(absent, sql` and `)} or exists (select 1 from ${sql.identifier(table)} where ${sql.join(matches, sql` and `)}))`;
  });

  return and(...conditions) ?? sql`1`;
}

function valueOf(spec: Readonly<TableSpec>, name: string, source: Readonly<Source>): SQL {
  const rewrite = spec.rewrites[name];

  if (rewrite !== undefined) return rewrite(source.get);

  if ([...spec.columns, ...spec.optional].some((field) => field.name === name)) {
    return source.get(name);
  }

  const value = spec.defaults[name];

  if (value === undefined) throw new Error(`${spec.name}.${name} has no restore default`);

  return sql`${value}`;
}

function selected(spec: Readonly<TableSpec>, source: Readonly<Source>) {
  return Object.fromEntries(
    Object.entries(getTableColumns(spec.table)).map(([key, column]) => [
      key,
      sql`${valueOf(spec, column.name, source)}`.as(column.name),
    ]),
  );
}

function sourceOf(rows: ReadonlyArray<Readonly<Row>>): Source {
  const json = JSON.stringify(rows);
  const [only] = rows;

  return rows.length === 1 && only !== undefined && utf8Length(json) > RESTORE_BIND_BYTES
    ? rowSource(only)
    : jsonSource(json);
}

export function insertRows(db: Database, spec: Readonly<TableSpec>, records: ReadonlyArray<Row>) {
  const source = sourceOf(records);
  const rows = db
    .select(selected(spec, source))
    .from(source.from)
    .where(parentsPresent(spec, source));

  const insert = db.insert(spec.table).select(rows);

  if (spec.singleton === null) return insert.onConflictDoNothing();

  const columns = Object.entries(getTableColumns(spec.table));
  const target = columns.find(([, column]) => column.primary)?.[1];

  if (target === undefined) throw new Error(`${spec.name} has no primary key`);

  return insert.onConflictDoUpdate({
    target,
    set: Object.fromEntries(
      columns
        .filter(([, column]) => !column.primary)
        .map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)]),
    ),
  });
}

const ItemId = z.number().int();

export async function restoredPages(
  db: Database,
  { name }: Readonly<TableSpec>,
  records: ReadonlyArray<Row>,
) {
  if (name !== "items") return [];

  const first = new Map<string, Row>();

  for (const row of records) {
    const id = ItemId.safeParse(row["id"]);
    const key = z.string().safeParse(row["normalized_url"]);
    if (id.success && key.success) {
      const at = `${String(id.data)} ${key.data}`;
      if (!first.has(at)) first.set(at, row);
    }
  }

  const held = [...first.values()].filter(
    (row) => z.string().safeParse(row[PENDING_PAGE_FIELD]).success,
  );

  if (held.length === 0) return [];

  const present = await db
    .select({ id: items.id })
    .from(items)
    .where(
      among(
        items.id,
        held.map((row) => ItemId.parse(row["id"])),
      ),
    );
  const known = new Set(present.map(({ id }) => id));
  const winners = held.filter((row) => !known.has(ItemId.parse(row["id"])));

  if (winners.length === 0) return [];

  const { from, get } = sourceOf(winners);

  return [
    pagesRestored(db, {
      from,
      id: get("id"),
      key: get("normalized_url"),
      address: get(PENDING_PAGE_ADDRESS_FIELD),
      page: get(PENDING_PAGE_FIELD),
    }),
  ];
}

const NULLABLE_TOPIC_ID = z.number().int().nullable();
const MAX_TABLE_RUNS = 400;

interface RowRun {
  readonly missingTopic: boolean;
  readonly records: ReadonlyArray<Row>;
}

export async function rowRuns(
  db: Database,
  { optionalTopic }: Readonly<TableSpec>,
  records: ReadonlyArray<Row>,
): Promise<ReadonlyArray<RowRun>> {
  if (optionalTopic === null) return [{ missingTopic: false, records }];
  const ids = records.map((row) => NULLABLE_TOPIC_ID.parse(row[optionalTopic]));
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (wanted.length === 0) return [{ missingTopic: false, records }];
  const found = await db.select({ id: topics.id }).from(topics).where(among(topics.id, wanted));
  const present = new Set(found.map((row) => row.id));
  const runs: Array<{ missingTopic: boolean; records: Array<Row> }> = [];
  for (const [index, row] of records.entries()) {
    const id = ids[index];
    const missingTopic = id !== null && id !== undefined && !present.has(id);
    let run = runs.at(-1);
    if (run?.missingTopic !== missingTopic) {
      if (runs.length === MAX_TABLE_RUNS) break;
      run = { missingTopic, records: [] };
      runs.push(run);
    }
    run.records.push(missingTopic ? { ...row, [optionalTopic]: null } : row);
  }
  return runs;
}

export function knownTable(name: string): TableSpec {
  const spec = tableSpec(name);

  if (spec === undefined) throw new Error(`${name} is not a restored table`);

  return spec;
}

export function checkedOneRow<Part extends { readonly records: ReadonlyArray<Readonly<Row>> }>(
  runs: ReadonlyArray<Part>,
): ReadonlyArray<Part> {
  if (runs.some(({ records }) => records.some((record) => record["id"] !== 1))) {
    throw new Error("A record of a one-row table has a key other than 1");
  }

  return [];
}
