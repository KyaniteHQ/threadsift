import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { itemTagsSet } from "../../../core/digest-state/item-tags.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { tags, topics } from "../../../core/schema/schema.ts";
import { itemPlaced } from "../../item/core/item-rows.ts";
import { CATALOG_VERSION, bumpVersion } from "./catalog.ts";

type NamedDigest = Readonly<Pick<SuppliedDigest, "topic" | "tags">>;

type NamedTag = Readonly<Pick<typeof tags.$inferSelect, "key" | "name">>;

function catalogEntries(digest: NamedDigest) {
  const names = new Map<string, NamedTag>();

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

type CatalogEntries = Readonly<ReturnType<typeof catalogEntries>>;

export interface KnownNames {
  readonly topic: string | null;
  readonly tags: ReadonlyMap<string, string>;
}

export async function knownNames(db: Database, digest: NamedDigest): Promise<KnownNames> {
  const entries = catalogEntries(digest);
  const [[topic], known] = await db.batch([
    db.select({ name: topics.name }).from(topics).where(eq(topics.key, entries.topic.key)),
    db
      .select({ key: tags.key, name: tags.name })
      .from(tags)
      .where(amongJson(tags.key, entries.tagKeys)),
  ]);

  return {
    topic: topic?.name ?? null,
    tags: new Map(known.map(({ key, name }) => [key, name])),
  };
}

function storedNames(known: KnownNames, { topic, tags: named }: CatalogEntries) {
  const topicName = known.topic ?? topic.name;
  const wanted = named.map(({ key, name }) => ({ key, name: known.tags.get(key) ?? name }));

  return {
    topicName,
    tagNames: wanted.map(({ name }) => name),
    current: sql`not exists (select 1 from ${topics} where ${topics.key} = ${topic.key} and ${topics.name} is not ${topicName}) and not exists (select 1 from json_each(${JSON.stringify(wanted)}) as wanted join ${tags} on ${tags.key} = json_extract(wanted.value, '$.key') where ${tags.name} is not json_extract(wanted.value, '$.name'))`,
  };
}

function catalogCurrent(version: number, entries: CatalogEntries) {
  const keys = entries.tagKeys;

  return sql`(${CATALOG_VERSION} = ${version} or (exists (select 1 from ${topics} where key = ${entries.topic.key}) and not exists (select 1 from json_each(${keys}) wanted where not exists (select 1 from ${tags} where key = wanted.value))))`;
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

function linkingWrites(db: Database, itemId: number, entries: CatalogEntries) {
  const keys = entries.tagKeys;
  const nextTopic = sql`(select id from ${topics} where key = ${entries.topic.key})`;

  return [
    newTopic(db, entries.topic),
    bumpVersion(db),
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
    itemPlaced(db, itemId, nextTopic),
    ...itemTagsSet(db, itemId, keys),
  ];
}

export interface PlacedDigest {
  readonly topicName: string;
  readonly tagNames: ReadonlyArray<string>;
  readonly current: SQL;
  readonly knownAt: (version: number) => SQL;
  readonly writes: (itemId: number) => ReadonlyArray<BatchItem<"sqlite">>;
}

export function placedDigest(db: Database, digest: NamedDigest, known: KnownNames): PlacedDigest {
  const entries = catalogEntries(digest);

  return {
    ...storedNames(known, entries),
    knownAt: (version) => catalogCurrent(version, entries),
    writes: (itemId) => linkingWrites(db, itemId, entries),
  };
}
