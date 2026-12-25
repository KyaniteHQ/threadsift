import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { closeIntakeJobs } from "../../../core/jobs/job-close.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { ResultOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, xVerifications } from "../../../core/schema/schema.ts";
import { pageDiscarded } from "./captured-page.ts";

export function readingStopped(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  how: Readonly<{ answering?: number }> = {},
) {
  return [
    ...closeIntakeJobs(db, itemId, how),
    pageDiscarded(db, itemId),
    db.delete(xVerifications).where(eq(xVerifications.itemId, sql`${itemId}`)),
  ] as const;
}

export function readingRestarted(
  db: Database,
  itemId: number,
  { address, now }: Readonly<{ address: string; now: number }>,
) {
  const [superseded, closed, ...discarded] = readingStopped(db, sql`${itemId}`);
  const reopened = openingItemJob(db, {
    kind: "fetch",
    address,
    now,
    where: sql`${items.id} = ${itemId} and changes() > 0`,
  });

  return {
    writes: [superseded, closed, reopened, ...discarded] as const,
    opened: (resultOf: ResultOf) => resultOf(reopened),
  };
}
