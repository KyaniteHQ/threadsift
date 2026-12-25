import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { statementsOf } from "../../../core/library-hold/change.ts";
import { loggedDigest, loggedTopic } from "../../../core/log/log-writes.ts";
import { items, itemTags, tags, topics } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { movedToTopic } from "../../item/core/item-rows.ts";
import { CATALOG_VERSION, bumpVersion } from "./catalog.ts";
import { pinnedDigest } from "./pins.ts";
import { departingOverview, openingOverview } from "./topic-departure.ts";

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

type CatalogEntries = Readonly<ReturnType<typeof catalogEntries>>;

async function storedTagNames(db: Database, entries: CatalogEntries) {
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

function linkingWrites(db: Database, itemId: number, entries: CatalogEntries, title: string) {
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
    movedToTopic(db, eq(items.id, itemId), nextTopic),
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

export interface PlacedDigest {
  readonly topicKey: string;
  readonly tagKeys: string;
  readonly tagNames: ReadonlyArray<string>;
  readonly current: SQL;
  readonly knownAt: (version: number) => SQL;
  readonly writes: (itemId: number, title: string) => ReadonlyArray<BatchItem<"sqlite">>;
}

export async function placedDigest(db: Database, digest: Readonly<Digest>): Promise<PlacedDigest> {
  const pinned = await pinnedDigest(db, digest);
  const entries = catalogEntries({ ...digest, tags: pinned.tags, topic: pinned.topic });
  const tagNames = await storedTagNames(db, entries);
  const topicKey = entries.topic.key;
  const { tagKeys } = entries;

  return {
    topicKey,
    tagKeys,
    tagNames: tagNames.names,
    current: sql`${pinned.current} and ${tagNames.current}`,
    knownAt: (version) => catalogCurrent(version, entries),
    writes: (itemId, title) => [
      ...linkingWrites(db, itemId, entries, title),
      ...loggedDigest(db, { itemId, title, topicKey, tagKeys }),
    ],
  };
}
