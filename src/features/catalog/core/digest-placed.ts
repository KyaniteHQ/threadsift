import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { TAG_IN_USE, TOPIC_IN_USE } from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { tags, topics } from "../../../core/schema/schema.ts";
import { entriesOf, filingWrites, spelledAsStored } from "./catalog-names.ts";
import { catalogVersion } from "./catalog.ts";

type NamedDigest = Readonly<Pick<SuppliedDigest, "topic" | "tags">>;

function catalogEntries(digest: NamedDigest) {
  const named = entriesOf(digest.tags);

  return {
    topic: { key: catalogKey(digest.topic), name: digest.topic },
    tags: named,
    tagKeys: JSON.stringify(named.map(({ key }) => key)),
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
  const tagNames = named.map(({ key, name }) => known.tags.get(key) ?? name);

  return {
    topicName,
    tagNames,
    current: sql`${spelledAsStored(topics, [topicName])} and ${spelledAsStored(tags, tagNames)}`,
  };
}

function catalogCurrent(db: Database, version: string, entries: CatalogEntries) {
  const topicKnown = sql`exists (select 1 from ${topics} where key = ${entries.topic.key} and ${TOPIC_IN_USE})`;
  const tagsKnown = sql`not exists (select 1 from json_each(${entries.tagKeys}) wanted where not exists (select 1 from ${tags} where key = wanted.value and ${TAG_IN_USE}))`;

  return sql`((${topicKnown} and ${tagsKnown}) or ${catalogVersion(db)} = ${version})`;
}

export interface PlacedDigest {
  readonly topicName: string;
  readonly tagNames: ReadonlyArray<string>;
  readonly current: SQL;
  readonly knownAt: (version: string) => SQL;
  readonly writes: (itemId: number) => ReadonlyArray<BatchItem<"sqlite">>;
}

export function placedDigest(db: Database, digest: NamedDigest, known: KnownNames): PlacedDigest {
  const entries = catalogEntries(digest);

  return {
    ...storedNames(known, entries),
    knownAt: (version) => catalogCurrent(db, version, entries),
    writes: (id) => filingWrites(db, [{ id, topic: digest.topic, tags: digest.tags }]),
  };
}
