import { and, desc, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { Digest } from "../../../core/contract/digest-schema.ts";
import { TAG_USES, TOPIC_USES } from "../../../core/kernel/catalog-uses.ts";
import { selectById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { statementsOf } from "../../../core/library-hold/change.ts";
import { loggedDigest, loggedTopic } from "../../../core/log/log-writes.ts";
import type { CatalogTable } from "../../../core/schema/catalog-tables.ts";
import {
  UninitializedDatabase,
  catalogVersion,
  items,
  itemTags,
  tags,
  topics,
} from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { CATALOG_NAME_LIMIT } from "./catalog-budget.ts";
import { pinnedDigest } from "./pins.ts";
import { departingOverview, openingOverview } from "./topic-departure.ts";

function catalogVersionRow(db: Database) {
  return selectById(db.select({ version: catalogVersion.version }), catalogVersion, 1);
}

function catalogEntries(digest: Readonly<Digest>) {
  const names = new Map<string, { readonly key: string; readonly name: string }>();

  for (const name of digest.tags) {
    const key = catalogKey(name);

    if (!names.has(key)) names.set(key, { key, name });
  }

  return {
    topic: { key: catalogKey(digest.topic), name: digest.topic },
    tags: [...names.values()],
    tagKeys: JSON.stringify([...names.keys()]),
  } as const;
}

export type CatalogEntries = Readonly<ReturnType<typeof catalogEntries>>;

export async function storedTagNames(db: Database, entries: CatalogEntries) {
  const known = await db
    .select({ key: tags.key, name: tags.name })
    .from(tags)
    .where(amongJson(tags.key, entries.tagKeys));

  const named = new Map(known.map(({ key, name }) => [key, name]));
  const wanted = entries.tags.map(({ key, name }) => ({ key, name: named.get(key) ?? name }));

  return {
    names: wanted.map(({ name }) => name),
    current: sql`not exists (select 1 from json_each(${JSON.stringify(wanted)}) as wanted join ${tags} on ${tags.key} = json_extract(wanted.value, '$.key') where ${tags.name} is not json_extract(wanted.value, '$.name'))`,
  };
}

export async function pinnedCatalog(db: Database, digest: Readonly<Digest>) {
  const pinned = await pinnedDigest(db, digest);

  return {
    pinned,
    entries: catalogEntries({ ...digest, tags: pinned.tags, topic: pinned.topic }),
  };
}

const CATALOG_VERSION = sql<number>`(select version from ${catalogVersion} where id = 1)`;

function versionOf(rows: ReadonlyArray<Readonly<{ version: number }>>): number {
  const [row] = rows;

  if (row === undefined) throw new UninitializedDatabase("catalog_version");

  return row.version;
}

export async function readCatalogVersion(db: Database): Promise<number> {
  return versionOf(await catalogVersionRow(db));
}

export function catalogCurrent(version: number, entries: CatalogEntries) {
  const keys = entries.tagKeys;

  return sql`(${CATALOG_VERSION} = ${version} or (exists (select 1 from ${topics} where key = ${entries.topic.key}) and not exists (select 1 from json_each(${keys}) wanted where not exists (select 1 from ${tags} where key = wanted.value))))`;
}

function topNames(db: Database, table: Readonly<SQLWrapper>, uses: Readonly<SQLWrapper>) {
  return db
    .select({ name: sql<string>`${table}.name` })
    .from(sql`${table}`)
    .orderBy(desc(sql`${uses}`), sql`${table}.id`)
    .limit(CATALOG_NAME_LIMIT);
}

export async function readCatalog(db: Database) {
  const [version, topicNames, tagNames] = await db.batch([
    catalogVersionRow(db),
    topNames(db, topics, TOPIC_USES),
    topNames(db, tags, TAG_USES),
  ]);

  return {
    version: versionOf(version),
    topics: topicNames.map(({ name }) => name),
    tags: tagNames.map(({ name }) => name),
  };
}

function bumpedWhen(db: Database, when: SQL, by: SQL) {
  return db
    .update(catalogVersion)
    .set({ version: sql`${catalogVersion.version} + ${by}` })
    .where(and(eq(catalogVersion.id, 1), when));
}

function bumpVersion(db: Database) {
  return bumpedWhen(db, sql`changes() > 0`, sql`changes()`);
}

export function retired(db: Database, table: CatalogTable, id: number, gone: SQL) {
  return [bumpedWhen(db, gone, sql`1`), db.delete(table).where(and(eq(table.id, id), gone))];
}

function newTopic(db: Database, { key, name }: CatalogEntries["topic"]) {
  return db.insert(topics).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        key: sql<string>`${key}`.as("key"),
        name: sql<string>`${name}`.as("name"),
      })
      .from(sql`(select 1)`)
      .where(sql`not exists (select 1 from ${topics} where key = ${key})`),
  );
}

export function itemTagsUnlinked(db: Database, itemId: number) {
  return db.delete(itemTags).where(eq(itemTags.itemId, itemId));
}

function linkingDigest(db: Database, itemId: number, entries: CatalogEntries, title: string) {
  const keys = entries.tagKeys;
  const nextTopic = sql`(select id from ${topics} where key = ${entries.topic.key})`;

  return [
    newTopic(db, entries.topic),
    ...loggedTopic(db, entries.topic.key, bumpVersion(db)),
    ...statementsOf(departingOverview(db, itemId, nextTopic)),
    ...STALE.digestLinked(db, { itemId, title, topicKey: entries.topic.key }),
    db
      .insert(tags)
      .select(
        db
          .select({
            id: sql<null>`null`.as("id"),
            key: sql<string>`json_extract(value, '$.key')`.as("key"),
            name: sql<string>`json_extract(value, '$.name')`.as("name"),
          })
          .from(sql`json_each(${JSON.stringify(entries.tags)})`)
          .where(sql`1`),
      )
      .onConflictDoNothing({ target: tags.key }),
    bumpVersion(db),
    db.update(items).set({ topicId: nextTopic }).where(eq(items.id, itemId)),
    db
      .delete(itemTags)
      .where(
        and(
          eq(itemTags.itemId, itemId),
          sql`${itemTags.tagId} not in (select id from ${tags} where ${amongJson(tags.key, keys)})`,
        ),
      ),
    db
      .insert(itemTags)
      .select(
        db
          .select({ itemId: sql<number>`${itemId}`.as("item_id"), tagId: tags.id })
          .from(sql`json_each(${keys}) wanted`)
          .innerJoin(tags, sql`${tags.key} = wanted.value`)
          .where(sql`1`),
      )
      .onConflictDoNothing(),
    openingOverview(db, nextTopic),
  ];
}

export function publishedLinks(
  db: Database,
  itemId: number,
  entries: CatalogEntries,
  title: string,
) {
  return [
    ...linkingDigest(db, itemId, entries, title),
    ...loggedDigest(db, {
      itemId,
      title,
      topicKey: entries.topic.key,
      tagKeys: entries.tagKeys,
    }),
  ];
}
