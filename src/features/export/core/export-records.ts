import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { z } from "zod";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { ITEM_FILES_STREAM } from "../../../core/contract/export-contract.ts";
import {
  OPEN_WORK_FIELD,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
  openOperationsCell,
} from "../../../core/contract/open-work.ts";
import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import {
  capturedAddressOf,
  capturedPageOf,
  capturesItem,
  isStoredPage,
} from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { unreadableDigestIn } from "../../../core/kernel/digest-stored.ts";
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

const NEWLINE_BYTES = 1;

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

const OpenWorkCell = z.string().transform(openOperationsCell);

const PendingPageCell = z.string().refine((stored) => isStoredPage(stored));

export class ExportRecordRefused extends Error {
  readonly itemId: number | null;

  constructor(row: Readonly<Record<string, string | number | null>>, cause: string) {
    super(cause);
    const id = z.number().safeParse(row["id"]);
    this.itemId = id.success ? id.data : null;
  }
}

const PendingDigestCell = z.string().refine((stored) => unreadableDigestIn(stored) === null);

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
  .map((name) =>
    name === ITEM_FILES_STREAM
      ? name
      : `${name}(${[...columnsOf(name), ...optionalOf(name)].join(" ")})`,
  )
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

interface TablePage {
  readonly rows: ReadonlyArray<RecordRow>;
  readonly openItems: number;
  readonly pendingDigests: boolean;
  readonly pendingPages: boolean;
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

function capturesAnItem(row: Readonly<Record<string, string | number | null>>): boolean {
  const address = z.string().safeParse(row[PENDING_PAGE_ADDRESS_FIELD]);
  const key = z.string().safeParse(row["normalized_url"]);
  const original = z.string().safeParse(row["original_url"]);

  return (
    address.success &&
    key.success &&
    original.success &&
    capturesItem(address.data, key.data, original.data)
  );
}

function recordOf(
  row: Readonly<Record<string, string | number | null>>,
  optional: ReadonlyArray<string>,
) {
  const record = Object.fromEntries(
    Object.entries(row).flatMap(([name, cell]): Array<[string, string | number | null]> => {
      if (name === ROW || name === COUNT) return [];
      if (!optional.includes(name)) return [[name, cell]];
      if (cell === null) return [];
      if (name === OPEN_WORK_FIELD) return [[name, OpenWorkCell.parse(cell)]];
      if (name === PENDING_DIGEST_FIELD) {
        return PendingDigestCell.safeParse(cell).success ? [[name, cell]] : [];
      }

      if (name === PENDING_PAGE_FIELD && !PendingPageCell.safeParse(cell).success) {
        throw new ExportRecordRefused(row, "the captured page is not a page Restore reads");
      }

      if (name === PENDING_PAGE_ADDRESS_FIELD && !capturesAnItem(row)) {
        throw new ExportRecordRefused(
          row,
          "the captured page does not match the link of its Item, or a link of the Item is over the byte limit",
        );
      }

      return [[name, cell]];
    }),
  );

  if (
    PENDING_PAGE_FIELD in record &&
    utf8Length(JSON.stringify(record)) + NEWLINE_BYTES > RESTORE_LINE_BYTES
  ) {
    throw new ExportRecordRefused(row, "the record with its captured page is too large");
  }

  return record;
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

export async function tablePage(
  db: Database,
  table: string,
  { after, limit, budget }: Readonly<{ after: number; limit: number; budget: number }>,
): Promise<TablePage> {
  const columns = columnsOf(table);
  const optional = optionalOf(table);

  const measured = measuredBytes(table, columns, optional);
  const carried = carriedBy(table);
  const bytes =
    carried === undefined
      ? measured
      : sql`${measured} + coalesce((select ${sizeOf(carried.columns)} from ${sql.identifier(carried.table)} where id = ${sql.identifier(table)}.${sql.identifier(carried.column)}), 0)`;
  const windowed = sql`select ${identifiers([...columns, ...optional])}, ${sql.identifier(ROW)}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${identifiers(columns)}, rowid as ${sql.identifier(ROW)}, ${bytes} as ${sql.identifier(OWN)}${optionalSelect(table)} from ${sql.identifier(table)} where rowid > ${after} order by rowid limit ${limit})`;

  const paged = sql`(${windowed}) as paged`;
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
  const rows = found.map((row) => recordOf(row, optional));

  return {
    carried: carried === undefined ? null : { table: carried.table, rows: carriedRows(records) },
    openItems: found.filter(
      (row) => row[OPEN_WORK_FIELD] !== undefined && row[OPEN_WORK_FIELD] !== null,
    ).length,
    pendingDigests: rows.some((row) => PENDING_DIGEST_FIELD in row),
    pendingPages: rows.some((row) => PENDING_PAGE_FIELD in row),
    rows,
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}
