import { and, eq, isNotNull, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestFailure } from "../contract/digest-failure.ts";
import { parseStoredDigest } from "../contract/digest-schema.ts";
import type { DigestId } from "../contract/digest-schema.ts";
import type { DigestOutcome } from "../contract/item-contract.ts";
import { INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import type { Database } from "./database.ts";
import { hasDigestSource } from "./digest-source.ts";
import { hasOpenJob, openJobsOfKinds } from "./job-rows.ts";
import { digests, items, itemTags, topics } from "./schema.ts";
import { among } from "./sql-expressions.ts";

export interface DigestRead {
  readonly id: number;
  readonly digest: DigestId | null;
  readonly tags: string | null;
  readonly topic?: string;
}

type StoredDigestRead =
  | { readonly kind: "readable"; readonly digest: ReturnType<typeof parseStoredDigest> }
  | { readonly kind: "unreadable"; readonly cause: unknown };

export function readStoredDigest(stored: string): StoredDigestRead {
  try {
    return { kind: "readable", digest: parseStoredDigest(stored) };
  } catch (cause) {
    return { kind: "unreadable", cause };
  }
}

export function isReadableDigest(read: Readonly<StoredDigestRead>) {
  return read.kind === "readable";
}

export function unreadableDigestIn(stored: string | null): string | null {
  return stored !== null && !isReadableDigest(readStoredDigest(stored)) ? stored : null;
}

export function storedDigestRead(db: Database, itemId: number) {
  return db.select({ digest: digests.digest }).from(digests).where(eq(digests.itemId, itemId));
}

export function unreadableDigestAmong(
  rows: ReadonlyArray<Readonly<{ digest: string }>>,
): string | null {
  const [stored] = rows;

  return stored === undefined || isReadableDigest(readStoredDigest(stored.digest))
    ? null
    : stored.digest;
}

function isJson(stored: Readonly<SQLWrapper>): SQL {
  return sql`json_valid(${stored})`;
}

const STORED_IS_JSON = isJson(digests.digest);

export function digestField(
  field: "title" | "summary",
  stored: Readonly<SQLWrapper>,
): SQL<string | null> {
  const path = sql.raw(`'$.${field}'`);

  return sql<
    string | null
  >`case when ${isJson(stored)} and json_type(${stored}, ${path}) = 'text' then json_extract(${stored}, ${path}) end`;
}

export function listedSummary(stored: Readonly<SQLWrapper>): SQL<string> {
  return sql<string>`coalesce(${digestField("summary", stored)}, '')`;
}

export function storedWithTopic(name: Readonly<SQLWrapper>): SQL {
  return sql`case when ${STORED_IS_JSON} then json_set(${digests.digest}, '$.topic', ${name}) else ${digests.digest} end`;
}

export function holdsTitleAndSummary(): SQL {
  return sql`(case when ${STORED_IS_JSON} then json_type(${digests.digest}, '$.title') = 'text' and json_type(${digests.digest}, '$.summary') = 'text' end) = 1`;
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

export const storedTags = sql<
  string | null
>`case when ${STORED_IS_JSON} then ${digests.digest} -> '$.tags' end`;

function seenIs(stored: Readonly<SQLWrapper>, field: "digest" | "tags" | "topic"): SQL {
  return sql`(select ${stored} from ${digests} where ${digests.itemId} = json_extract(seen.value, '$.id')) is json_extract(seen.value, ${`$.${field}`})`;
}

export function unchangedDigests(reads: ReadonlyArray<DigestRead>): SQL {
  return sql`select json_extract(seen.value, '$.id') from json_each(${JSON.stringify(reads)}) as seen where ${seenIs(digests.id, "digest")} and ${seenIs(storedTags, "tags")} and (json_type(seen.value, '$.topic') is null or ${seenIs(digests.topic, "topic")})`;
}

export function allStoredDigests(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      id: digests.id,
      itemId: digests.itemId,
      digest: digests.digest,
      tags: storedTags,
      topic: digests.topic,
    })
    .from(digests)
    .where(among(digests.itemId, itemIds));
}

export interface StoredDigest {
  readonly id: DigestId;
  readonly itemId: number;
  readonly digest: string;
  readonly tags: string | null;
  readonly topic: string;
}

const DIGEST_ACTIVITY = sql`(case when exists ${openJobsOfKinds(INTAKE_JOB_KINDS)} then 'none' when exists ${hasOpenJob("digest")} then 'pending' else coalesce(${items.digestFailure}, 'none') end)`;

export const DIGEST_VIEW_COLUMNS = {
  digestTitle: sql<string | null>`${digests.title}`.as("digest_title"),
  digestTopic: sql<
    string | null
  >`coalesce((select ${topics.name} from ${topics} where ${topics.id} = ${items.topicId}), ${digests.topic})`.as(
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
