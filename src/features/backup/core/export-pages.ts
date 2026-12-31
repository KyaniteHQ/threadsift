import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { z } from "zod";

import type { Unfinished } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD, PENDING_PAGE_FIELD } from "../../../core/contract/open-work.ts";
import type { OpenWorkField } from "../../../core/contract/open-work.ts";
import { hasOpenJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, libraryChanges, suppliedDigests } from "../../../core/schema/schema.ts";
import { capturedAddressOf, capturedPageOf } from "../../item/core/captured-page.ts";
import { exportedXNote } from "../../x/core/x-owed-reads.ts";
import { recordOf } from "./export-record-line.ts";
import { columnsOf, itemIdOf, optionalOf, optionalSelect } from "./export-records.ts";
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

function identifiers(
  names: ReadonlyArray<string>,
  read: (name: string) => SQLWrapper = (name) => sql.identifier(name),
): SQL {
  return sql.join(
    names.map((name) => read(name)),
    sql`, `,
  );
}

function readColumns(table: string, columns: ReadonlyArray<string>): SQL {
  return identifiers(columns, (name) =>
    table === ITEMS && name === items.xNote.name
      ? sql`${exportedXNote()} as ${sql.identifier(name)}`
      : sql.identifier(name),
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
}

interface ChangedRow {
  readonly key: string;
  readonly row: RecordRow | null;
}

interface ChangedPage extends Page {
  readonly rows: ReadonlyArray<ChangedRow>;
}

function measuredBytes(
  table: string,
  columns: ReadonlyArray<string>,
  optional: ReadonlyArray<OpenWorkField>,
): SQL {
  const captured = optional.includes(PENDING_PAGE_FIELD)
    ? sql` + ${escapedBytesOf(capturedPageOf(itemIdOf(table)))} + ${escapedBytesOf(capturedAddressOf(itemIdOf(table)))}`
    : sql``;

  return sql`${sizeOf(columns)}${captured}`;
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

  return sql`changed.last as ${sql.identifier(ROW)}, changed.row_key as ${sql.identifier(KEY)}, ${sql.identifier(table)}.rowid is not null as ${sql.identifier(FOUND)} from ${changed} left join ${sql.identifier(table)} on ${sql.join(same, sql` and `)} order by changed.last`;
}

function windowedRows(table: string, source: SQL, marks: ReadonlyArray<string>): SQL {
  const columns = columnsOf(table);
  const optional = optionalOf(table);
  const bytes = measuredBytes(table, columns, optional);

  return sql`select ${identifiers([...columns, ...optional, ...marks])}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${readColumns(table, columns)}, ${bytes} as ${sql.identifier(OWN)}${optionalSelect(table)}, ${source})`;
}

function pageRead(
  db: Database,
  table: string,
  { budget }: Readonly<Pick<PageRead, "budget">>,
  source: SQL,
  marks: ReadonlyArray<string>,
) {
  const fields = [...columnsOf(table), ...optionalOf(table), ...marks, COUNT];

  return db
    .select(fieldsOf("paged", fields))
    .from(sql`(${windowedRows(table, source, marks)}) as paged`)
    .where(sql`${sql.identifier(RUNNING)} - ${sql.identifier(OWN)} < ${budget}`)
    .orderBy(sql`paged.${sql.identifier(ROW)}`);
}

type PageRecords = Awaited<ReturnType<typeof pageRead>>;

function pageOf(records: PageRecords, { after, limit }: Readonly<PageRead>) {
  const found = records.map((row) => PageRowSchema.parse(row));
  const last = z.number().safeParse(found.at(-1)?.[ROW]);
  const read = z.number().safeParse(found.at(-1)?.[COUNT]);

  return {
    found,
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}

function tableRead(db: Database, table: string, request: Readonly<PageRead>) {
  return pageRead(db, table, request, tableRows(table, request), [ROW]);
}

function tablePageOf(table: string, request: Readonly<PageRead>, records: PageRecords): TablePage {
  const { found, last, done } = pageOf(records, request);
  const optional = new Set(optionalOf(table));
  const rows = found.map((row) => recordOf(cellsOf(row), optional));

  return {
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
  const records = await pageRead(db, table, request, changedRows(table, request, span), [
    ROW,
    KEY,
    FOUND,
  ]);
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
      suppliedDigests: sql<number>`(select count(*) from ${suppliedDigests} where ${hasOpenJob(undefined, suppliedDigests.itemId)})`,
      pendingPages: countOf(PENDING_PAGE_FIELD),
    })
    .from(sql`(select 1${optionalSelect(ITEMS)} from ${items})`);

  return counted ?? { openItems: 0, suppliedDigests: 0, pendingPages: 0 };
}
