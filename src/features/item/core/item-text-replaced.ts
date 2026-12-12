import { and, eq, inArray, lt, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { SINGLE_MODEL_CALL, SINGLE_MODEL_CALL_USED } from "../../../core/contract/job-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digestField, hasDigest, storedTags } from "../../../core/kernel/digest-stored.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import { opening } from "../../../core/kernel/job-rows.ts";
import { jobIs } from "../../../core/kernel/job-tables.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { digests, items, jobs, relatedItems } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";

export function itemTextReplaced(db: Database, where: SQL, sameTextAt: number | null) {
  const unchanged = sameTextAt === null ? sql`0` : sql`${items.generation} = ${sameTextAt + 1}`;

  return [
    db
      .update(items)
      .set({ readingProgress: null, readToEnd: false })
      .where(and(where, not(unchanged))),
    ...STALE.itemChanged(db, where),
  ] as const;
}

type PublishedDigest = Readonly<
  Pick<typeof digests.$inferSelect, "itemId" | "generation" | "digest" | "topic">
>;

function tagSet(stored: SQL): SQL {
  return sql`(select json_group_array(value order by value) from (select distinct value from json_each(${stored}, '$.tags')))`;
}

function tagsDiffer(digest: string, keyedAlike: string | null): SQL {
  const sets = sql`(case when json_valid(${digests.digest}) then case when json_type(${digests.digest}, '$.tags') = 'array' then ${tagSet(sql`${digests.digest}`)} end end) is not ${tagSet(sql`${digest}`)}`;
  const repeated = sql`(case when json_valid(${digests.digest}) then (select count(*) from json_each(${digests.digest}) where key = 'tags') > 1 end) is 1`;
  const changed =
    keyedAlike === null ? sets : sql`(${sets} and ${storedTags} is not ${keyedAlike})`;

  return sql`(${repeated} or ${changed})`;
}

function explanationChanged(
  { itemId, digest, topic }: PublishedDigest,
  role: "candidate" | "source",
  keyedAlike: string | null,
): SQL {
  const differs = [
    sql`${digestField("title", digests.digest)} is not json_extract(${digest}, '$.title')`,
    sql`${digests.topic} is not ${topic}`,
    sql`${digestField("summary", digests.digest)} is not json_extract(${digest}, '$.summary')`,
    ...(role === "source" ? [tagsDiffer(digest, keyedAlike)] : []),
  ];

  return sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and (${sql.join(differs, sql` or `)}))`;
}

export function replacedTextDigested(
  db: Database,
  stored: PublishedDigest,
  now: number,
  keyedAlike: string | null,
) {
  const { itemId, generation } = stored;
  const unverified = not(hasDigest(itemId));
  const replaced = sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and ${lt(digests.generation, generation)})`;
  const outdated =
    or(unverified, replaced, explanationChanged(stored, "candidate", keyedAlike)) ?? sql`0`;
  const revised = or(unverified, explanationChanged(stored, "source", keyedAlike)) ?? sql`0`;
  const linking = (source: SQL) =>
    and(
      sql`${source} in (select ${relatedItems.itemId} from ${relatedItems} where ${relatedItems.relatedId} = ${itemId})`,
      outdated,
    ) ?? sql`0`;

  return [
    ...closeMatchingJobs(
      db,
      and(
        eq(jobs.kind, "related_pick"),
        sql`not (${jobIs("queued")} and ${jobs.page} is null and ${jobs.waitReason} is null)`,
        linking(sql`${jobs.itemId}`),
      ) ?? sql`0`,
    ),
    ...closeMatchingJobs(
      db,
      and(
        eq(jobs.kind, "related_pick"),
        eq(jobs.itemId, itemId),
        inArray(jobs.page, [SINGLE_MODEL_CALL, SINGLE_MODEL_CALL_USED]),
      ) ?? sql`0`,
    ),
    opening(db, {
      kind: "related_pick",
      address: sql`${items.originalUrl}`,
      now,
      page: SINGLE_MODEL_CALL,
      where: and(providerSet(), linking(sql`${items.id}`)) ?? sql`0`,
    }),
    ...STALE.itemChanged(db, linking(sql`${items.id}`)),
    db.delete(relatedItems).where(and(eq(relatedItems.relatedId, itemId), outdated)),
    db.delete(relatedItems).where(and(eq(relatedItems.itemId, itemId), revised)),
  ] as const;
}
