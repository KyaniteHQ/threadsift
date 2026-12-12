import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { ITEM_FILES_STREAM, UnfinishedItemSchema } from "../../../core/contract/export-contract.ts";
import type { UnfinishedItem } from "../../../core/contract/export-contract.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { openItemJobKinds } from "../../../core/kernel/job-rows.ts";

export type RecordRow = Readonly<Record<string, string | number | null>>;

const FIRST_TABLES = ["topics", "tags"] as const;

const carriedTables = Object.entries(BACKUP_TABLES).flatMap(([table, spec]) =>
  spec.scope !== "per-item" && spec.scope !== "whole-table"
    ? [{ table, parent: spec.scope.carriedBy, column: spec.scope.column, columns: spec.columns }]
    : [],
);

function carriedBy(table: string) {
  return carriedTables.find(({ parent }) => parent === table);
}

const ROW = "__row";

const COUNT = "__count";

const OWN = "__own";

const RUNNING = "__running";

const OPEN = "__open";

function openWork(table: string) {
  return table === "items"
    ? {
        names: [OPEN],
        select: sql`, ${openItemJobKinds(sql`${sql.identifier(table)}.${sql.identifier("id")}`)} as ${sql.identifier(OPEN)}`,
      }
    : { names: [], select: sql`` };
}

const CellSchema = z.union([z.string(), z.number(), z.null()]);

const PageRowSchema = z.record(z.string(), CellSchema);

export const STREAMS: ReadonlyArray<string> = [
  ...FIRST_TABLES,
  ...Object.keys(BACKUP_TABLES).filter(
    (name) =>
      !carriedTables.some(({ table }) => table === name) &&
      !FIRST_TABLES.some((first) => first === name),
  ),
  ITEM_FILES_STREAM,
];

function columnsOf(table: string): ReadonlyArray<string> {
  return backupTable(table).columns;
}

const recordStreams = STREAMS.flatMap((name) => {
  const carried = carriedBy(name);
  return carried === undefined ? [name] : [name, carried.table];
});

export const STREAM_LIST = recordStreams
  .map((name) => (name === ITEM_FILES_STREAM ? name : `${name}(${columnsOf(name).join(" ")})`))
  .join(",");

function fieldsOf(table: string, columns: ReadonlyArray<string>) {
  return Object.fromEntries(
    columns.map((name) => [
      name,
      sql`${sql.identifier(table)}.${sql.identifier(name)}`.as(`${table}_${name}`),
    ]),
  );
}

function identifiers(names: ReadonlyArray<string>): SQL {
  return sql.join(
    names.map((name) => sql.identifier(name)),
    sql`, `,
  );
}

function sizeOf(columns: ReadonlyArray<string>): SQL {
  return sql.join(
    columns.map((column) => sql`coalesce(length(cast(${sql.identifier(column)} as blob)), 0)`),
    sql` + `,
  );
}

interface TablePage {
  readonly rows: ReadonlyArray<RecordRow>;
  readonly unfinished: ReadonlyArray<UnfinishedItem>;
  readonly carried: { readonly table: string; readonly rows: ReadonlyArray<RecordRow> } | null;
  readonly last: number;
  readonly done: boolean;
}

function carriedRows(
  records: ReadonlyArray<{ readonly parent?: unknown }>,
): ReadonlyArray<RecordRow> {
  const parents = new Map<number, RecordRow>();
  for (const record of records) {
    const row = PageRowSchema.parse(record.parent);
    const id = z.number().safeParse(row["id"]);
    if (id.success) parents.set(id.data, row);
  }
  return [...parents.entries()].toSorted(([a], [b]) => a - b).map(([, row]) => row);
}

function unfinishedOf(row: Readonly<Record<string, string | number | null>>) {
  const kinds = z.string().safeParse(row[OPEN]);

  return kinds.success
    ? [
        UnfinishedItemSchema.parse({
          item: row["id"],
          operations: kinds.data.split(",").toSorted(),
        }),
      ]
    : [];
}

export async function tablePage(
  db: Database,
  table: string,
  { after, limit, budget }: Readonly<{ after: number; limit: number; budget: number }>,
): Promise<TablePage> {
  const columns = columnsOf(table);
  const open = openWork(table);

  const carried = carriedBy(table);
  const bytes =
    carried === undefined
      ? sizeOf(columns)
      : sql`${sizeOf(columns)} + coalesce((select ${sizeOf(carried.columns)} from ${sql.identifier(carried.table)} where id = ${sql.identifier(table)}.${sql.identifier(carried.column)}), 0)`;
  const windowed = sql`select ${identifiers([...columns, ...open.names])}, ${sql.identifier(ROW)}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${identifiers(columns)}, rowid as ${sql.identifier(ROW)}, ${bytes} as ${sql.identifier(OWN)}${open.select} from ${sql.identifier(table)} where rowid > ${after} order by rowid limit ${limit})`;

  const paged = sql`(${windowed}) as paged`;
  const source =
    carried === undefined
      ? paged
      : sql`${paged} left join ${sql.identifier(carried.table)} on ${sql.identifier(carried.table)}.id = paged.${sql.identifier(carried.column)}`;
  const rowFields = fieldsOf("paged", [...columns, ...open.names, ROW, COUNT]);
  const selection =
    carried === undefined
      ? { row: rowFields }
      : { row: rowFields, parent: fieldsOf(carried.table, carried.columns) };
  const page = db
    .select(selection)
    .from(source)
    .where(sql`${sql.identifier(RUNNING)} - ${sql.identifier(OWN)} < ${budget}`)
    .orderBy(sql`paged.${sql.identifier(ROW)}`);

  const records = carried === undefined ? await page : (await db.batch([page]))[0];
  const found = records.map(({ row }) => PageRowSchema.parse(row));
  const last = z.number().safeParse(found.at(-1)?.[ROW]);
  const read = z.number().safeParse(found.at(-1)?.[COUNT]);

  return {
    carried: carried === undefined ? null : { table: carried.table, rows: carriedRows(records) },
    unfinished: found.flatMap((row) => unfinishedOf(row)),
    rows: found.map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([name]) => name !== ROW && name !== COUNT && name !== OPEN),
      ),
    ),
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}
