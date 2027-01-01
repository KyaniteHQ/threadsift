import { and, eq, isNotNull, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestFailure } from "../contract/digest-failure.ts";
import type { DigestOutcome } from "../contract/item-contract.ts";
import { NameListSchema } from "../contract/item-wire.ts";
import { INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import { topicColor } from "../contract/topic-color.ts";
import { hasOpenJob, hasOpenJobOf } from "../jobs/job-rows.ts";
import type { Database } from "../kernel/database.ts";
import { digests, items, itemTags, tags, topics } from "../schema/schema.ts";
import { hasDigestSource } from "./digest-source.ts";
import { itemTagsRemoved } from "./item-tags.ts";

function digestOf(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`from ${digests} where ${digests.itemId} = ${itemId}`;
}

export function hasDigest(itemId: number | SQLWrapper): SQL {
  return sql`exists (select 1 ${digestOf(itemId)})`;
}

function coversGeneration(itemGeneration: Readonly<SQLWrapper>): SQL {
  return sql`${digests.generation} <= ${itemGeneration}`;
}

export type DigestRule = "current" | "stored";

export function digestOn(rule: DigestRule): SQL {
  const owned = eq(digests.itemId, items.id);

  return rule === "stored" ? owned : (and(owned, coversGeneration(items.generation)) ?? sql`0`);
}

function generationOfItem(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`(select digested.generation from ${items} as digested where digested.id = ${itemId})`;
}

function currentDigestOf(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`${digestOf(itemId)} and ${coversGeneration(generationOfItem(itemId))}`;
}

export function hasCurrentDigest(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 ${currentDigestOf(itemId)})`;
}

export function hasAheadDigest(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 ${digestOf(itemId)} and not ${coversGeneration(generationOfItem(itemId))})`;
}

export function hasOlderDigest(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 ${digestOf(itemId)} and ${digests.generation} < ${generationOfItem(itemId)})`;
}

export function digestGenerationBy(
  itemId: number | Readonly<SQLWrapper>,
  rule: DigestRule,
): SQL<number | null> {
  const digest = rule === "stored" ? digestOf(itemId) : currentDigestOf(itemId);

  return sql<number | null>`(select ${digests.generation} ${digest})`;
}

export function aheadDigestDeletes(
  db: Database,
  owner: Readonly<{ id: Readonly<SQLWrapper>; generation: Readonly<SQLWrapper> }>,
) {
  return [
    itemTagsRemoved(db, owner.id, hasAheadDigest(owner.id)),
    db
      .delete(digests)
      .where(and(eq(digests.itemId, owner.id), not(coversGeneration(owner.generation)))),
  ] as const;
}

export function digestStillOwed(): SQL {
  return or(not(hasCurrentDigest(items.id)), isNotNull(items.digestMarker)) ?? sql`0`;
}

export function linkedTagIds(itemId: Readonly<SQLWrapper>): SQL<string> {
  return sql<string>`(select coalesce(json_group_array(tag_id), '[]') from (select ${itemTags.tagId} as tag_id from ${itemTags} where ${itemTags.itemId} = ${itemId} order by ${itemTags.tagId}))`;
}

export const ITEM_TAG_ORDER = sql`${itemTags}.rowid`;

export function tagIdsInOrder(itemId: Readonly<SQLWrapper>): SQL<string> {
  return sql<string>`(select json_group_array(${itemTags.tagId} order by ${ITEM_TAG_ORDER}) from ${itemTags} where ${itemTags.itemId} = ${itemId})`;
}

export function linkedTagNames(itemId: Readonly<SQLWrapper>) {
  return sql<string>`(select json_group_array(${tags.name} order by ${ITEM_TAG_ORDER}) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${itemId})`.mapWith(
    (names: string) => NameListSchema.parse(JSON.parse(names)),
  );
}

export function postLanguage(): SQL<string | null> {
  return sql<
    string | null
  >`(case when ${digests.generation} = ${items.generation} then ${digests.postLanguage} end)`;
}

const DIGEST_ACTIVITY = sql`(case when ${hasOpenJobOf(INTAKE_JOB_KINDS)} then 'none' when ${hasOpenJob("digest")} then 'pending' else coalesce(${items.digestMarker}, 'none') end)`;

export const DIGEST_VIEW_COLUMNS = {
  digestTitle: sql<string | null>`${digests.title}`.as("digest_title"),
  digestLanguage: sql<string | null>`${digests.language}`.as("digest_language"),
  postLanguage: postLanguage().as("post_language"),
  digestTopic: sql<
    string | null
  >`(select ${topics.name} from ${topics} where ${topics.id} = ${items.topicId})`.as(
    "digest_topic",
  ),
  digestTopicKey: sql<
    string | null
  >`(select ${topics.key} from ${topics} where ${topics.id} = ${items.topicId})`.as(
    "digest_topic_key",
  ),
  digestTopicColor: sql<number | null>`${items.topicId}`
    .mapWith(topicColor)
    .as("digest_topic_color"),
  digestOutcome:
    sql<DigestOutcome>`case when ${DIGEST_ACTIVITY} in ('none', 'pending') then ${DIGEST_ACTIVITY} else 'failed' end`.as(
      "digest_outcome",
    ),
  digestFailure:
    sql<DigestFailure | null>`case when ${DIGEST_ACTIVITY} in ('none', 'pending') then null else ${DIGEST_ACTIVITY} end`.as(
      "digest_failure",
    ),
};

export const DIGEST_SOURCE_COLUMNS = {
  digestSource: sql<boolean>`${hasDigestSource()}`.mapWith(Boolean).as("digest_source"),
};

export function retitled(rows: ReadonlyArray<Readonly<{ id: number; title: string | null }>>) {
  return rows.flatMap(({ id, title }) => (title === null ? [] : { id, title }));
}

export function digestsRetitled(db: Database, titles: string) {
  return db
    .update(digests)
    .set({ title: sql`json_extract(named.value, '$.title')` })
    .from(sql`json_each(${titles}) as named`)
    .where(sql`${digests.itemId} = json_extract(named.value, '$.id')`);
}

export function digestReplaced(
  db: Database,
  stored: Readonly<Omit<typeof digests.$inferInsert, "id">>,
) {
  return [
    db.delete(digests).where(eq(digests.itemId, stored.itemId)),
    db.insert(digests).values(stored),
  ] as const;
}
