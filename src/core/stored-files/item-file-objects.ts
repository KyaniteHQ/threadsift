import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import {
  ITEM_FILES_ROOT,
  ITEM_OBJECTS_ROOT,
  itemObjectKey,
  parseFileKey,
} from "../contract/file-keys.ts";
import type { Database } from "../kernel/database.ts";
import { among } from "../kernel/sql-expressions.ts";
import { HOLDS_LIBRARY, holdsNoRestore } from "../library-hold/restore-hold.ts";
import { itemFileObjects, items, media, restoreRuns } from "../schema/schema.ts";
import type { RestoreRow } from "../schema/schema.ts";

export interface ObjectRow {
  readonly id: string;
  readonly key: string;
  readonly restoreId: number;
}

export function physicalKey(row: ObjectRow): string {
  const file = parseFileKey(row.key);

  if (file === null) throw new Error("Stored Item object has no logical file key");

  return itemObjectKey(file.itemId, row.restoreId, row.id);
}

const CURRENT_RUN = sql`(select id from restores where wrote = 1 order by id desc limit 1)`;

function objectPath(key: SQLWrapper) {
  return sql`${ITEM_OBJECTS_ROOT} || substr(${key}, ${ITEM_FILES_ROOT.length + 1}, instr(substr(${key}, ${ITEM_FILES_ROOT.length + 1}), '/')) || obj.restore_id || '-' || obj.id`;
}

export function resolvedFile(key: SQLWrapper): SQL<string | null> {
  return sql<string | null>`(select case
    when r.id is null or r.generation_files = 0 or r.state = 'cancelled' then ${key}
    when obj.absent = 1 then null
    when obj.id is not null then ${objectPath(key)}
    when r.state = 'done' then ${key} end
    from (select 1) left join restores r on r.id = ${CURRENT_RUN}
    left join item_file_objects obj on obj.restore_id = r.id and obj.key = ${key} and obj.published = 1)`;
}

export function copiesOf(db: Database, itemId: number) {
  const stem = ITEM_FILES_ROOT + String(itemId);
  return db
    .select()
    .from(itemFileObjects)
    .where(sql`${itemFileObjects.key} >= ${stem + "/"} and ${itemFileObjects.key} < ${stem + "0"}`);
}

export function capturedFiles(keys: ReadonlyArray<string>, copies: ReadonlyArray<ObjectRow>) {
  const names = new Set(keys);
  return [...names, ...copies.flatMap((row) => (names.has(row.key) ? [physicalKey(row)] : []))];
}

interface Reservation {
  readonly key: string;
  readonly absent: boolean;
}

async function reservedFiles(
  db: Database,
  run: Readonly<RestoreRow>,
  entries: ReadonlyArray<Reservation>,
) {
  if (entries.length === 0) return [];

  const rows = await db
    .insert(itemFileObjects)
    .select(
      db
        .select({
          id: sql<string>`lower(hex(randomblob(16)))`.as("id"),
          restoreId: sql<number>`${run.id}`.as("restore_id"),
          key: sql<string>`json_extract(value, '$.key')`.as("key"),
          published: sql<boolean>`0`.as("published"),
          absent: sql<boolean>`json_extract(value, '$.absent')`.as("absent"),
        })
        .from(sql`json_each(${JSON.stringify(entries)})`).where(sql`exists (
      select 1 from ${restoreRuns} where id = ${run.id} and state = 'running'
      and phase = ${run.phase} and cursor = ${run.cursor} and generation_files = 1)`),
    )
    .returning();

  if (rows.length !== entries.length) throw new Error("Restore moved before file reservation");

  return rows;
}

type Reserved = typeof itemFileObjects.$inferSelect;

function publication(db: Database, run: Readonly<RestoreRow>, rows: ReadonlyArray<Reserved>) {
  const expected = JSON.stringify(rows.map(({ id, key, absent }) => [id, key, Number(absent)]));
  const matches = and(
    eq(itemFileObjects.restoreId, run.id),
    eq(itemFileObjects.published, false),
    sql`(id, key, absent) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') from json_each(${expected}))`,
  );

  return {
    holds: sql`(select count(*) from ${itemFileObjects} where ${matches}) = ${rows.length}`,
    writes: [db.update(itemFileObjects).set({ published: true }).where(matches)],
  };
}

interface RestoredFiles<File extends Readonly<{ key: string }>> {
  readonly stored: ReadonlyArray<File>;
  readonly missing: ReadonlyArray<string>;
}

export async function restoredFiles<File extends Readonly<{ key: string }>>(
  db: Database,
  run: Readonly<RestoreRow>,
  { stored, missing }: Readonly<RestoredFiles<File>>,
  put: (targets: ReadonlyArray<File>) => Promise<void>,
) {
  const rows = await reservedFiles(db, run, [
    ...stored.map(({ key }) => ({ key, absent: false })),
    ...missing.map((key) => ({ key, absent: true })),
  ]);
  const places = new Map(rows.map((row) => [row.key, physicalKey(row)]));
  const targets = stored.map((file) => {
    const key = places.get(file.key);

    if (key === undefined) throw new Error("Missing Restore file reservation");

    return { ...file, key };
  });

  await put(targets);

  return { written: targets.map(({ key }) => key), ...publication(db, run, rows) };
}

const ABANDONED = sql<number>`(published = 0 or restore_id is not (
  select id from restores where id = ${CURRENT_RUN} and generation_files = 1 and state <> 'cancelled')
  or (not exists (select 1 from ${items} where ${items.postTextKey} = item_file_objects.key)
    and not exists (select 1 from ${media} where ${media.fileKey} = item_file_objects.key)))`;

export function retireObjects(db: Database, rows: ReadonlyArray<ObjectRow>, undoRun?: number) {
  const eligible =
    undoRun === undefined
      ? and(holdsNoRestore(db), ABANDONED)
      : eq(itemFileObjects.restoreId, undoRun);
  return db.delete(itemFileObjects).where(
    and(
      eligible,
      among(
        itemFileObjects.id,
        rows.map(({ id }) => id),
      ),
    ),
  );
}

export function namedLocation(location: SQLWrapper) {
  const logical = sql`case when substr(${location}, 1, ${ITEM_OBJECTS_ROOT.length}) = ${ITEM_OBJECTS_ROOT}
    then (select key from item_file_objects where id = substr(${location}, -32))
    else ${location} end`;

  return sql`exists (select 1 from (select ${items.postTextKey} as name from ${items}
    where ${items.postTextKey} = ${logical} union all select ${media.fileKey} from ${media} where ${media.fileKey} = ${logical}) refs
    where ${resolvedFile(sql`refs.name`)} = ${location})`;
}

export async function unreferenced(db: Database, keys: ReadonlyArray<string>) {
  const candidates = keys.filter(
    (key) => key.startsWith(ITEM_FILES_ROOT) || key.startsWith(ITEM_OBJECTS_ROOT),
  );
  if (candidates.length === 0) return keys;

  const protectedKeys = await db
    .select({ key: sql<string>`listed.value` })
    .from(sql`json_each(${JSON.stringify(candidates)}) listed`)
    .where(sql`${namedLocation(sql`listed.value`)} or (
      substr(listed.value, 1, ${ITEM_FILES_ROOT.length}) = ${ITEM_FILES_ROOT} and exists
        (select 1 from ${restoreRuns} where ${HOLDS_LIBRARY} and generation_files = 0))`);
  const keep = new Set(protectedKeys.map(({ key }) => key));

  return keys.filter((key) => !keep.has(key));
}

export async function abandonedObjects(db: Database, after: string | null, limit: number) {
  const page = await db
    .select({
      id: itemFileObjects.id,
      key: itemFileObjects.key,
      restoreId: itemFileObjects.restoreId,
      absent: itemFileObjects.absent,
      free: sql<number>`${holdsNoRestore(db)}`.as("free"),
      abandoned: ABANDONED.as("abandoned"),
    })
    .from(itemFileObjects)
    .where(sql`${itemFileObjects.id} > ${after ?? ""}`)
    .orderBy(itemFileObjects.id)
    .limit(limit);

  if (page[0]?.free === 0) return null;
  return {
    rows: page.filter((row) => row.abandoned === 1),
    cursor: page.length === limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export function objectsOfRun(db: Database, restoreId: number, limit: number) {
  return db
    .select()
    .from(itemFileObjects)
    .where(eq(itemFileObjects.restoreId, restoreId))
    .limit(limit);
}

export function mappedJobId(restoreId: number) {
  return sql`(select coalesce(max(cast(substr(key, instr(key, '-') + 1) as integer)), 0)
    from ${itemFileObjects} where restore_id = ${restoreId})`;
}
