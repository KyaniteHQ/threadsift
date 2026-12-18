import { and, eq, isNotNull, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestFailure } from "../contract/digest-failure.ts";
import { parsePendingDigest } from "../contract/digest-schema.ts";
import type { DigestId } from "../contract/digest-schema.ts";
import type { DigestOutcome } from "../contract/item-contract.ts";
import { TagNamesSchema } from "../contract/item-wire.ts";
import { INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import type { Database } from "./database.ts";
import { hasDigestSource } from "./digest-source.ts";
import { hasOpenJob, openJobsOfKinds } from "./job-rows.ts";
import { digests, items, itemTags, tags, topics } from "./schema.ts";
import { among } from "./sql-expressions.ts";

export function readPendingDigest(pending: string): ReturnType<typeof parsePendingDigest> | null {
  try {
    return parsePendingDigest(pending);
  } catch {
    return null;
  }
}

export function unreadablePendingIn(pending: string | null): string | null {
  return pending !== null && readPendingDigest(pending) === null ? pending : null;
}

export function hasDigest(itemId: number | SQLWrapper): SQL {
  return sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId})`;
}

export function digestGeneration(itemId: number | Readonly<SQLWrapper>): SQL<number | null> {
  return sql<
    number | null
  >`(select ${digests.generation} from ${digests} where ${digests.itemId} = ${itemId})`;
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
  return sql`from ${digests} where ${digests.itemId} = ${itemId} and ${coversGeneration(generationOfItem(itemId))}`;
}

export function hasCurrentDigest(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 ${currentDigestOf(itemId)})`;
}

export function hasAheadDigest(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and not ${coversGeneration(generationOfItem(itemId))})`;
}

export function currentDigestGeneration(itemId: number | Readonly<SQLWrapper>): SQL<number | null> {
  return sql<number | null>`(select ${digests.generation} ${currentDigestOf(itemId)})`;
}

export function digestGenerationBy(
  itemId: number | Readonly<SQLWrapper>,
  rule: DigestRule,
): SQL<number | null> {
  return rule === "stored" ? digestGeneration(itemId) : currentDigestGeneration(itemId);
}

export function aheadDigestDeletes(
  db: Database,
  owner: Readonly<{ id: Readonly<SQLWrapper>; generation: Readonly<SQLWrapper> }>,
) {
  return [
    db.delete(itemTags).where(and(eq(itemTags.itemId, owner.id), hasAheadDigest(owner.id))),
    db
      .delete(digests)
      .where(and(eq(digests.itemId, owner.id), not(coversGeneration(owner.generation)))),
  ] as const;
}

export function digestStillOwed(): SQL {
  return or(not(hasCurrentDigest(items.id)), isNotNull(items.digestFailure)) ?? sql`0`;
}

export function storedDigestIs(itemId: Readonly<SQLWrapper>, digestId: Readonly<SQLWrapper>): SQL {
  return sql`${digestId} = (select ${digests.id} from ${digests} where ${digests.itemId} = ${itemId})`;
}

export function linkedTagIds(itemId: Readonly<SQLWrapper>): SQL<string> {
  return sql<string>`(select coalesce(json_group_array(tag_id), '[]') from (select ${itemTags.tagId} as tag_id from ${itemTags} where ${itemTags.itemId} = ${itemId} order by ${itemTags.tagId}))`;
}

interface DigestLinks {
  readonly id: number;
  readonly digest: DigestId;
  readonly tagIds: string;
  readonly topicId: number | null;
}

function seen(field: keyof DigestLinks): SQL {
  return sql`json_extract(seen.value, ${`$.${field}`})`;
}

export function unchangedDigests(reads: ReadonlyArray<DigestLinks>): SQL {
  return sql`select ${seen("id")} from json_each(${JSON.stringify(reads)}) as seen where (select ${digests.id} from ${digests} where ${digests.itemId} = ${seen("id")}) is ${seen("digest")} and (select ${items.topicId} from ${items} where ${items.id} = ${seen("id")}) is ${seen("topicId")} and ${linkedTagIds(seen("id"))} = ${seen("tagIds")}`;
}

export function allStoredDigests(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      id: digests.itemId,
      digest: digests.id,
      title: digests.title,
      summary: digests.summary,
      topicId: items.topicId,
      topic: topics.name,
      tags: sql<string>`(select json_group_array(${tags.name} order by ${itemTags}.rowid) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${digests.itemId})`.mapWith(
        (names: string) => TagNamesSchema.parse(JSON.parse(names)),
      ),
      tagIds: linkedTagIds(digests.itemId),
    })
    .from(digests)
    .innerJoin(items, eq(items.id, digests.itemId))
    .leftJoin(topics, eq(topics.id, items.topicId))
    .where(among(digests.itemId, itemIds));
}

export interface StoredDigest extends DigestLinks {
  readonly title: string;
  readonly summary: string;
  readonly topic: string | null;
  readonly tags: ReadonlyArray<string>;
}

const DIGEST_ACTIVITY = sql`(case when exists ${openJobsOfKinds(INTAKE_JOB_KINDS)} then 'none' when exists ${hasOpenJob("digest")} then 'pending' else coalesce(${items.digestFailure}, 'none') end)`;

export const DIGEST_VIEW_COLUMNS = {
  digestTitle: sql<string | null>`${digests.title}`.as("digest_title"),
  digestTopic: sql<
    string | null
  >`(select ${topics.name} from ${topics} where ${topics.id} = ${items.topicId})`.as(
    "digest_topic",
  ),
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
