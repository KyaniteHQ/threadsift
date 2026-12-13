import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { z } from "zod";

import { joinedBytes } from "../../../core/contract/encoding.ts";
import {
  END_STREAMS,
  EXPORT_ENTRY_BYTES,
  ITEM_FILES_STREAM,
} from "../../../core/contract/export-contract.ts";
import {
  OPEN_WORK_FIELD,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { capturedAddressOf, capturedPageOf } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { openItemJobKinds } from "../../../core/kernel/job-rows.ts";
import { recordOf } from "./export-record-line.ts";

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

export function carriedColumn(table: string): string | undefined {
  return carriedBy(table)?.column;
}

const ROW = "__row";

const COUNT = "__count";

const OWN = "__own";

const RUNNING = "__running";

function optionalOf(table: string): ReadonlyArray<string> {
  return backupTable(table).optional ?? [];
}

const READ_FOR_THE_ITEM = {
  [OPEN_WORK_FIELD]: openItemJobKinds,
  [PENDING_PAGE_FIELD]: capturedPageOf,
  [PENDING_PAGE_ADDRESS_FIELD]: capturedAddressOf,
};

function readOf(name: string) {
  return Object.entries(READ_FOR_THE_ITEM).find(([field]) => field === name)?.[1];
}

function itemIdOf(table: string): SQL {
  return sql`${sql.identifier(table)}.${sql.identifier("id")}`;
}

function optionalSelect(table: string): SQL {
  return sql.join(
    optionalOf(table).map((name) => {
      const read = readOf(name);

      return read === undefined
        ? sql`, ${sql.identifier(name)}`
        : sql`, ${read(itemIdOf(table))} as ${sql.identifier(name)}`;
    }),
    sql``,
  );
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
  ...END_STREAMS,
];

function isEndStream(name: string): boolean {
  return END_STREAMS.some((end) => end === name);
}

function columnsOf(table: string): ReadonlyArray<string> {
  return backupTable(table).columns;
}

const recordStreams = STREAMS.flatMap((name) => {
  const carried = carriedBy(name);
  return carried === undefined ? [name] : [name, carried.table];
});

export const STREAM_LIST = recordStreams
  .map((name) => {
    if (name === ITEM_FILES_STREAM) return name;

    return isEndStream(name)
      ? `${name}@2`
      : `${name}(${[...columnsOf(name), ...optionalOf(name)].join(" ")})`;
  })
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

export function rowBytes(table: string): SQL {
  return sizeOf(columnsOf(table));
}

export function recordEntries(lines: ReadonlyArray<Uint8Array>): ReadonlyArray<Uint8Array> {
  const entries: Array<Uint8Array> = [];
  let current: Array<Uint8Array> = [];
  let bytes = 0;

  for (const line of lines) {
    if (bytes > 0 && bytes + line.length > EXPORT_ENTRY_BYTES) {
      entries.push(joinedBytes(current));
      current = [];
      bytes = 0;
    }

    current.push(line);
    bytes += line.length;
  }

  return bytes === 0 ? entries : [...entries, joinedBytes(current)];
}

export interface TablePage {
  readonly rows: ReadonlyArray<RecordRow>;
  readonly rowids: ReadonlyArray<number>;
  readonly openItems: number;
  readonly pendingDigests: number;
  readonly pendingPages: number;
  readonly carried: { readonly table: string; readonly rows: ReadonlyArray<RecordRow> } | null;
  readonly last: number | null;
  readonly done: boolean;
}

export function countsOf(rows: ReadonlyArray<RecordRow>) {
  const count = (field: string) => rows.filter((row) => field in row).length;

  return {
    openItems: count(OPEN_WORK_FIELD),
    pendingDigests: count(PENDING_DIGEST_FIELD),
    pendingPages: count(PENDING_PAGE_FIELD),
  };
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
  readonly scope?: Readonly<{ column: "id" | "item_id"; id: number }>;
}

function boundsOf({ after, scope }: Readonly<PageRead>): SQL {
  const bounds = [
    ...(after === null ? [] : [sql`rowid > ${after}`]),
    ...(scope === undefined ? [] : [sql`${sql.identifier(scope.column)} = ${scope.id}`]),
  ];

  return bounds.length === 0 ? sql`` : sql` where ${sql.join(bounds, sql` and `)}`;
}

function cellsOf(row: RecordRow): RecordRow {
  return Object.fromEntries(Object.entries(row).filter(([name]) => name !== ROW && name !== COUNT));
}

function windowedRows(table: string, request: Readonly<PageRead>): SQL {
  const { limit } = request;
  const columns = columnsOf(table);
  const optional = optionalOf(table);
  const measured = measuredBytes(table, columns, optional);
  const carried = carriedBy(table);
  const bytes =
    carried === undefined
      ? measured
      : sql`${measured} + coalesce((select ${sizeOf(carried.columns)} from ${sql.identifier(carried.table)} where id = ${sql.identifier(table)}.${sql.identifier(carried.column)}), 0)`;

  return sql`select ${identifiers([...columns, ...optional])}, ${sql.identifier(ROW)}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${identifiers(columns)}, rowid as ${sql.identifier(ROW)}, ${bytes} as ${sql.identifier(OWN)}${optionalSelect(table)} from ${sql.identifier(table)}${boundsOf(request)} order by rowid limit ${limit})`;
}

export async function tablePage(
  db: Database,
  table: string,
  request: Readonly<PageRead>,
): Promise<TablePage> {
  const { after, limit, budget } = request;
  const columns = columnsOf(table);
  const optional = optionalOf(table);
  const carried = carriedBy(table);
  const paged = sql`(${windowedRows(table, request)}) as paged`;
  const source =
    carried === undefined
      ? paged
      : sql`${paged} left join ${sql.identifier(carried.table)} on ${sql.identifier(carried.table)}.id = paged.${sql.identifier(carried.column)}`;
  const rowFields = fieldsOf("paged", [...columns, ...optional, ROW, COUNT]);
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
  const rows = found.map((row) => recordOf(cellsOf(row), optional));

  return {
    carried: carried === undefined ? null : { table: carried.table, rows: carriedRows(records) },
    ...countsOf(rows),
    rows,
    rowids: found.map((row) => z.number().parse(row[ROW])),
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}
