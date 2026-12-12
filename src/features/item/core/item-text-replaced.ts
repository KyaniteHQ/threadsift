import { and, eq, lt, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { SINGLE_MODEL_CALL } from "../../../core/contract/job-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import { opening } from "../../../core/kernel/job-rows.ts";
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

interface ReplacedDigest {
  readonly itemId: number;
  readonly generation: number;
  readonly now: number;
}

export function replacedTextDigested(
  db: Database,
  { itemId, generation, now }: Readonly<ReplacedDigest>,
) {
  const replaced = sql`exists (select 1 from ${digests} where ${digests.itemId} = ${itemId} and ${lt(digests.generation, generation)})`;
  const linking = (source: SQL) =>
    and(
      sql`${source} in (select ${relatedItems.itemId} from ${relatedItems} where ${relatedItems.relatedId} = ${itemId})`,
      replaced,
    ) ?? sql`0`;

  return [
    ...closeMatchingJobs(
      db,
      and(eq(jobs.kind, "related_pick"), linking(sql`${jobs.itemId}`)) ?? sql`0`,
    ),
    opening(db, {
      kind: "related_pick",
      address: sql`${items.originalUrl}`,
      now,
      page: SINGLE_MODEL_CALL,
      where: and(providerSet(), linking(sql`${items.id}`)) ?? sql`0`,
    }),
    ...STALE.itemChanged(db, linking(sql`${items.id}`)),
    db.delete(relatedItems).where(and(eq(relatedItems.relatedId, itemId), replaced)),
  ] as const;
}
