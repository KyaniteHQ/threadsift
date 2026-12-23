import { and, eq, isNotNull, lt, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { hasDigest } from "../../../core/kernel/digest-stored.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import { openingItemJob } from "../../../core/kernel/job-rows.ts";
import { jobIs } from "../../../core/kernel/job-tables.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import {
  IS_READ,
  digests,
  items,
  itemTags,
  jobs,
  relatedItems,
  tags,
  topics,
} from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";

const READING_AFTER = {
  "other-text": { readingProgress: null, readToEnd: false },
  "post-gone": { readingProgress: null, readToEnd: IS_READ },
};

export function itemTextReplaced(db: Database, where: SQL, by: keyof typeof READING_AFTER) {
  return [
    db.update(items).set(READING_AFTER[by]).where(where),
    ...STALE.itemChanged(db, where),
  ] as const;
}

type PublishedDigest = Readonly<
  Pick<typeof digests.$inferSelect, "itemId" | "generation" | "title" | "summary"> & {
    topicKey: string;
    tagKeys: string;
  }
>;

function topicDiffers({ itemId, topicKey }: PublishedDigest): SQL {
  return sql`(select ${topics.key} from ${topics} where ${topics.id} = (select ${items.topicId} from ${items} where ${items.id} = ${itemId})) is not ${topicKey}`;
}

function tagsDiffer({ itemId, tagKeys }: PublishedDigest): SQL {
  const linked = sql`select ${tags.key} from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${itemId}`;

  return sql`(exists (${linked} and ${tags.key} not in (select value from json_each(${tagKeys}))) or exists (select 1 from json_each(${tagKeys}) as wanted where wanted.value not in (${linked})))`;
}

function explanationChanged(published: PublishedDigest, role: "candidate" | "source"): SQL {
  const { itemId, title, summary } = published;
  const differs = [
    sql`${digests.title} is not ${title}`,
    topicDiffers(published),
    sql`${digests.summary} is not ${summary}`,
    ...(role === "source" ? [tagsDiffer(published)] : []),
  ];

  return sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and (${sql.join(differs, sql` or `)}))`;
}

export function replacedTextDigested(db: Database, published: PublishedDigest, now: number) {
  const { itemId, generation } = published;
  const unverified = not(hasDigest(itemId));
  const replaced = sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and ${lt(digests.generation, generation)})`;
  const outdated = or(unverified, replaced, explanationChanged(published, "candidate")) ?? sql`0`;
  const revised = or(unverified, explanationChanged(published, "source")) ?? sql`0`;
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
        sql`not (${jobIs("queued")} and ${jobs.singleCall} is null and ${jobs.waitReason} is null)`,
        linking(sql`${jobs.itemId}`),
      ) ?? sql`0`,
    ),
    ...closeMatchingJobs(
      db,
      and(eq(jobs.kind, "related_pick"), eq(jobs.itemId, itemId), isNotNull(jobs.singleCall)) ??
        sql`0`,
    ),
    openingItemJob(db, {
      kind: "related_pick",
      now,
      singleCall: "unspent",
      where: and(providerSet(), linking(sql`${items.id}`)) ?? sql`0`,
    }),
    ...STALE.itemChanged(db, linking(sql`${items.id}`)),
    db.delete(relatedItems).where(and(eq(relatedItems.relatedId, itemId), outdated)),
    db.delete(relatedItems).where(and(eq(relatedItems.itemId, itemId), revised)),
  ] as const;
}
