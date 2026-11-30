import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import { ITEM_FILES_STREAM } from "../../../core/contract/export-contract.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { hasOpenJob } from "../../../core/kernel/job-rows.ts";

export type RecordRow = Readonly<Record<string, string | number | null>>;

const FIRST_TABLES = ["topics", "tags"] as const;

const TASKS = "ai_tasks";

const ROW = "__row";

const COUNT = "__count";

const OWN = "__own";

const RUNNING = "__running";

const CellSchema = z.union([z.string(), z.number(), z.null()]);

const PageRowSchema = z.record(z.string(), CellSchema);

export const STREAMS: readonly string[] = [
  ...FIRST_TABLES,
  ...Object.keys(BACKUP_TABLES).filter(
    (name) =>
      backupTable(name).scope !== "per-item-digest-tasks" &&
      !FIRST_TABLES.some((first) => first === name),
  ),
  ITEM_FILES_STREAM,
];

function columnsOf(table: string): readonly string[] {
  return backupTable(table).columns;
}

const recordStreams = STREAMS.flatMap((name) => (name === "digests" ? [name, TASKS] : [name]));

export const STREAM_LIST = recordStreams
  .map((name) => (name === ITEM_FILES_STREAM ? name : `${name}(${columnsOf(name).join(" ")})`))
  .join(",");

function fieldsOf(columns: readonly string[]) {
  return Object.fromEntries(columns.map((name) => [name, sql`${sql.identifier(name)}`]));
}

function identifiers(names: readonly string[]): SQL {
  return sql.join(
    names.map((name) => sql.identifier(name)),
    sql`, `,
  );
}

function sizeOf(columns: readonly string[]): SQL {
  return sql.join(
    columns.map((column) => sql`coalesce(length(cast(${sql.identifier(column)} as blob)), 0)`),
    sql` + `,
  );
}

interface TablePage {
  readonly rows: readonly RecordRow[];
  readonly tasks: readonly RecordRow[];
  readonly first: number;
  readonly last: number;
  readonly done: boolean;
}

export async function tablePage(
  db: Database,
  table: string,
  { after, limit, budget }: Readonly<{ after: number; limit: number; budget: number }>,
): Promise<TablePage> {
  const columns = columnsOf(table);

  const bytes =
    table === "digests"
      ? sql`${sizeOf(columns)} + coalesce((select ${sizeOf(columnsOf(TASKS))} from ai_tasks where id = digests.task_id), 0)`
      : sizeOf(columns);
  const windowed = sql`select ${identifiers(columns)}, ${sql.identifier(ROW)}, ${sql.identifier(OWN)}, sum(${sql.identifier(OWN)}) over (order by ${sql.identifier(ROW)}) as ${sql.identifier(RUNNING)}, count(*) over () as ${sql.identifier(COUNT)} from (select ${identifiers(columns)}, rowid as ${sql.identifier(ROW)}, ${bytes} as ${sql.identifier(OWN)} from ${sql.identifier(table)} where rowid > ${after} order by rowid limit ${limit})`;

  const page = db
    .select(fieldsOf([...columns, ROW, COUNT]))
    .from(sql`(${windowed}) as paged`)
    .where(sql`${sql.identifier(RUNNING)} - ${sql.identifier(OWN)} < ${budget}`)
    .orderBy(sql`${sql.identifier(ROW)}`);

  const [records, parents] =
    table === "digests"
      ? await db.batch([
          page,
          db
            .select(fieldsOf(columnsOf(TASKS)))
            .from(sql`${sql.identifier(TASKS)}`)
            .where(sql`id in (select task_id from (${page}))`),
        ])
      : [await page, []];

  const found = z.array(PageRowSchema).parse(records);

  const first = z.number().safeParse(found.at(0)?.[ROW]);
  const last = z.number().safeParse(found.at(-1)?.[ROW]);
  const read = z.number().safeParse(found.at(-1)?.[COUNT]);

  return {
    tasks: z.array(PageRowSchema).parse(parents),
    rows: found.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([name]) => name !== ROW && name !== COUNT)),
    ),
    first: first.success ? first.data : after,
    last: last.success ? last.data : after,
    done: !read.success || (read.data < limit && read.data === found.length),
  };
}

export async function openItemCount(
  db: Database,
  { first, last }: Readonly<{ first: number; last: number }>,
) {
  const [counted] = await db
    .select({ count: sql<number>`count(*)` })
    .from(sql`items`)
    .where(
      sql`id >= ${first} and id <= ${last} and exists ${hasOpenJob(undefined, sql`items.id`)}`,
    );

  return counted?.count ?? 0;
}
