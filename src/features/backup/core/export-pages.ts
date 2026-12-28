import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { z } from "zod";

import type { Unfinished } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD, PENDING_PAGE_FIELD } from "../../../core/contract/open-work.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, libraryChanges, suppliedDigests } from "../../../core/schema/schema.ts";
import { capturedAddressOf, capturedPageOf } from "../../item/core/captured-page.ts";
import { CARRIED_TABLES } from "./backup-tables.ts";
import { recordOf } from "./export-record-line.ts";
import {
  carriedBy,
  columnsOf,
  itemIdOf,
  optionalOf,
  optionalSelect,
  readOf,
} from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import { rowKeyColumns } from "./library-changes.ts";

const ITEMS = "items";

const ROW = "__row";

const COUNT = "__count";

const OWN = "__own";

const RUNNING = "__running";

const KEY = "__key";

const FOUND = "__found";

const isCell = (cell: unknown): boolean =>
  cell === null || typeof cell === "string" || Number.isFinite(cell);

const PageRowSchema = z.custom<RecordRow>(
  (row) =>
    typeof row === "object" && row !== null && Object.values(row).every((cell) => isCell(cell)),
);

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

function bytesOf(cell: Readonly<SQLWrapper>): SQL {
  return sql`coalesce(length(cast(${cell} as blob)), 0)`;
}

function escapedBytesOf(cell: Readonly<SQLWrapper>): SQL {
  const quotes = sql`length(page) - length(replace(page, ${'"'}, ''))`;
  const backslashes = sql`length(page) - length(replace(page, ${"\\"}, ''))`;

  return sql`(select coalesce(${bytesOf(sql`page`)} + ${quotes} + ${backslashes}, 0) from (select ${cell} as page))`;
}

function sizeOf(columns: ReadonlyArray<string>): SQL {
  return sql.join(
    columns.map((column) => bytesOf(sql.identifier(column))),
    sql` + `,
  );
}

interface Page {
  readonly last: number | null;
  readonly done: boolean;
}

export interface TablePage extends Page {
  readonly rows: ReadonlyArray<RecordRow>;
  readonly openItems: number;
  readonly carried: { readonly table: string; readonly rows: ReadonlyArray<RecordRow> } | null;
}

interface ChangedRow {
  readonly key: string;
  readonly row: RecordRow | null;
}

interface ChangedPage extends Page {
  readonly rows: ReadonlyArray<ChangedRow>;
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

function measuredBytes(
  table: string,
  columns: ReadonlyArray<string>,
  optional: ReadonlyArray<string>,
): SQL {
  const stored = optional.filter((name) => readOf(name) === undefined);
  const captured = optional.includes(PENDING_PAGE_FIELD)
    ? sql` + ${escapedBytesOf(capturedPageOf(itemIdOf(table)))} + ${escapedBytesOf(capturedAddressOf(itemIdOf(table)))}`
    : sql``;

  return sql`${sizeOf([...columns, ...stored])}${captured}`;
}

interface PageRead {
  readonly after: number | null;
  readonly limit: number;
  readonly budget: number;
}

export interface ChangeSpan {
  readonly from: number;
  readonly upto: number;
}

const MARKS: ReadonlySet<string> = new Set([ROW, COUNT, KEY, FOUND]);

function cellsOf(row: RecordRow): RecordRow {
  const cells: Record<string, RecordRow[string]> = {};

  for (const name of Object.keys(row)) {
    if (!MARKS.has(name)) cells[name] = row[name] ?? null;
  }

  return cells;
}

function tableRows(table: string, { after, limit }: Readonly<PageRead>): SQL {
  const bounds = after === null ? sql`` : sql` where rowid > ${after}`;

  return sql`rowid as ${sql.identifier(ROW)} from ${sql.identifier(table)}${bounds} order by rowid limit ${limit}`;
}

function inExport(table: string): SQL {
  const carrier = CARRIED_TABLES.find((carried) => carried.table === table);

  return carrier === undefined
    ? sql``
    : sql` and ${sql.identifier(table)}.id in (select ${sql.identifier(carrier.column)} from ${sql.identifier(carrier.parent)})`;
}

function changedRows(
  table: string,
  { after, limit }: Readonly<PageRead>,
  { from, upto }: Readonly<ChangeSpan>,
): SQL {
  const changed = sql`(select ${libraryChanges.rowKey} as row_key, max(${libraryChanges.seq}) as last from ${libraryChanges} where ${libraryChanges.tableName} = ${table} and ${libraryChanges.seq} > ${from} and ${libraryChanges.seq} <= ${upto} group by ${libraryChanges.rowKey} having max(${libraryChanges.seq}) > ${after ?? from} order by last limit ${limit}) as changed`;
  const same = rowKeyColumns(table).map(
    (column, at) =>
      sql`${sql.identifier(table)}.${sql.identifier(column)} = json_extract(changed.row_key, ${sql.raw(`'$[${String(at)}]'`)})`,
  );

  return sql`changed.last as ${sql.identifier(ROW)}, changed.row_key as ${sql.identifier(KEY)}, ${sql.identifier(table)}.rowid is not null as ${sql.identifier(FOUND)} from ${changed} left join ${sql.identifier(table)} on ${sql.join(same, sql` and `)}${inExport(table)} order by changed.last`;
}

interface PageExtras {
  readonly marks: ReadonlyArray<string>;
  readonly carried: Readonly<NonNullable<ReturnType<typeof carriedBy>>> | undefined;
}

function windowedRows(table: string, source: SQL, { marks, carried }: Readonly<PageExtras>): SQL {
  const columns = columnsOf(table);
  const optional = optionalOf(table);
  const measured = measuredBytes(table, columns, optional);
  const bytes =
    carried === undefined
      ? measured
      : sql`${measured} + coalesce((select ${sizeOf(carried.columns)} from ${sql.identifier(carried.table)} where id = ${sql.identifier(table)}.${sql.identifier(carried.column)}), 0)`;

  return sql`select ${identifiers([...columns, ...optional, ...marks])}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${identifiers(columns)}, ${bytes} as ${sql.identifier(OWN)}${optionalSelect(table)}, ${source})`;
}

function pageRead(
  db: Database,
  table: string,
  { budget }: Readonly<Pick<PageRead, "budget">>,
  source: SQL,
  extras: Readonly<PageExtras>,
) {
  const { marks, carried } = extras;
  const columns = columnsOf(table);
  const optional = optionalOf(table);
  const paged = sql`(${windowedRows(table, source, extras)}) as paged`;
  const from =
    carried === undefined
      ? paged
      : sql`${paged} left join ${sql.identifier(carried.table)} on ${sql.identifier(carried.table)}.id = paged.${sql.identifier(carried.column)}`;
  const rowFields = fieldsOf("paged", [...columns, ...optional, ...marks, COUNT]);
  const selection =
    carried === undefined
      ? { row: rowFields }
      : { row: rowFields, parent: fieldsOf(carried.table, carried.columns) };

  return db
    .select(selection)
    .from(from)
    .where(sql`${sql.identifier(RUNNING)} - ${sql.identifier(OWN)} < ${budget}`)
    .orderBy(sql`paged.${sql.identifier(ROW)}`);
}

type PageRecords = Awaited<ReturnType<typeof pageRead>>;

function pageOf(records: PageRecords, { after, limit }: Readonly<PageRead>) {
  const found = records.map(({ row }) => PageRowSchema.parse(row));
  const last = z.number().safeParse(found.at(-1)?.[ROW]);
  const read = z.number().safeParse(found.at(-1)?.[COUNT]);

  return {
    found,
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}

function tableRead(db: Database, table: string, request: Readonly<PageRead>) {
  return pageRead(db, table, request, tableRows(table, request), {
    marks: [ROW],
    carried: carriedBy(table),
  });
}

function tablePageOf(table: string, request: Readonly<PageRead>, records: PageRecords): TablePage {
  const carried = carriedBy(table);
  const { found, last, done } = pageOf(records, request);
  const optional = new Set(optionalOf(table));
  const rows = found.map((row) => recordOf(cellsOf(row), optional));

  return {
    carried: carried === undefined ? null : { table: carried.table, rows: carriedRows(records) },
    openItems: rows.filter((row) => OPEN_WORK_FIELD in row).length,
    rows,
    last,
    done,
  };
}

export async function tablePage(
  db: Database,
  table: string,
  request: Readonly<PageRead>,
): Promise<TablePage> {
  const [records] = await db.batch([tableRead(db, table, request)]);

  return tablePageOf(table, request, records);
}

export async function firstPages(
  db: Database,
  tables: ReadonlyArray<string>,
  size: Readonly<Pick<PageRead, "limit" | "budget">>,
): Promise<ReadonlyMap<string, TablePage>> {
  const request = { ...size, after: null };
  const [first, ...rest] = tables.map((table) => tableRead(db, table, request));

  if (first === undefined) return new Map();

  const pages = await db.batch([first, ...rest]);

  return new Map(
    tables.map((table, at) => [table, tablePageOf(table, request, pages[at] ?? [])] as const),
  );
}

export async function changedPage(
  db: Database,
  table: string,
  request: Readonly<PageRead>,
  span: Readonly<ChangeSpan>,
): Promise<ChangedPage> {
  const records = await pageRead(db, table, request, changedRows(table, request, span), {
    marks: [ROW, KEY, FOUND],
    carried: undefined,
  });
  const { found, last, done } = pageOf(records, request);
  const optional = new Set(optionalOf(table));

  return {
    rows: found.map((row) => ({
      key: z.string().parse(row[KEY]),
      row: row[FOUND] === 1 ? recordOf(cellsOf(row), optional) : null,
    })),
    last,
    done,
  };
}

function countOf(field: string) {
  return sql<number>`count(${sql.identifier(field)})`;
}

export async function unfinishedItems(db: Database): Promise<Unfinished> {
  const [counted] = await db
    .select({
      openItems: countOf(OPEN_WORK_FIELD),
      suppliedDigests: sql<number>`(select count(*) from ${suppliedDigests})`,
      pendingPages: countOf(PENDING_PAGE_FIELD),
    })
    .from(sql`(select 1${optionalSelect(ITEMS)} from ${items})`);

  return counted ?? { openItems: 0, suppliedDigests: 0, pendingPages: 0 };
}
