import { and, eq, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestFailure } from "../contract/digest-failure.ts";
import { hasOpenJob, openingItemJob } from "../jobs/job-rows.ts";
import { wokenBotWaits } from "../jobs/job-waiting.ts";
import type { ResultOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { digests, items } from "../schema/schema.ts";
import type { JobRow } from "../schema/schema.ts";
import { keptNotUpdated } from "./digest-marker.ts";
import { hasDigestSource } from "./digest-source.ts";
import { digestGenerationBy, digestStillOwed } from "./digest-stored.ts";
import { wokenCallerDigests } from "./digest-waiting.ts";
import { holdsSupplied, suppliedIdOf } from "./supplied-digest.ts";

export function eligibleDigest(scope: Readonly<SQLWrapper>) {
  return and(sql`${scope}`, hasDigestSource(), not(hasOpenJob("digest"))) ?? sql`0`;
}

export function openingDigest(
  db: Database,
  { scope, now }: Readonly<{ scope: Readonly<SQLWrapper>; now: number }>,
) {
  return openingItemJob(db, { kind: "digest", now, where: eligibleDigest(scope) });
}

export function owedDigest(
  db: Database,
  job: Readonly<Pick<JobRow, "itemId" | "attemptSupplied">>,
) {
  return openingDigest(db, {
    scope:
      and(
        eq(items.id, sql`${job.itemId}`),
        holdsSupplied(),
        sql`${suppliedIdOf()} is not ${job.attemptSupplied}`,
      ) ?? sql`0`,
    now: Date.now(),
  });
}

export function sentDigestDue(db: Database, scope: Readonly<SQLWrapper>) {
  return openingDigest(db, {
    scope: and(sql`${scope}`, holdsSupplied()) ?? sql`0`,
    now: Date.now(),
  });
}

function digestCurrent(): SQL {
  return and(not(digestStillOwed()), not(holdsSupplied())) ?? sql`0`;
}

export function digestCarried(
  db: Database,
  item: Readonly<{ id: Readonly<SQLWrapper>; generation: Readonly<SQLWrapper> }>,
  from: number,
) {
  const reusable = sql`exists (select 1 from ${items} where ${items.id} = ${item.id} and not ${digestStillOwed()} and not ${hasOpenJob("digest")})`;

  return db
    .update(digests)
    .set({ generation: sql<number>`(${item.generation})` })
    .where(and(eq(digests.itemId, item.id), eq(digests.generation, from), reusable));
}

export function digestAfterFetch(
  db: Database,
  job: Readonly<{ itemId: number | Readonly<SQLWrapper>; unchanged: boolean }>,
) {
  const configured = or(holdsSupplied(), providerSet()) ?? sql`0`;
  const now = Date.now();

  const reused =
    and(digestCurrent(), eq(digestGenerationBy(items.id, "stored"), items.generation)) ?? sql`0`;
  const worthDigesting = job.unchanged ? not(reused) : sql`1`;

  const opening = openingDigest(db, {
    scope: and(eq(items.id, job.itemId), configured, worthDigesting) ?? sql`0`,
    now,
  });
  const writes = [
    opening,
    wokenBotWaits(db, { moved: { kind: "item-content", itemId: job.itemId }, now }),
    wokenCallerDigests(db, { itemId: job.itemId, now }),
    ...keptNotUpdated(
      db,
      job.itemId,
      sql<DigestFailure>`case when ${hasDigestSource()} then 'provider-unset' else 'text-empty' end`,
      or(and(sql`not (${configured})`, worthDigesting), not(hasDigestSource())) ?? sql`0`,
    ),
  ];

  return { writes, opened: (resultOf: ResultOf) => resultOf(opening) };
}
