import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { FreshAddress } from "../../../core/contract/stored-address.ts";
import { closeIntakeJobs } from "../../../core/jobs/job-close.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { ResultOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { verificationDropped } from "../../../core/x-verifications/x-verification-rows.ts";
import { pageDiscarded } from "./captured-page.ts";

function resultsDiscarded(db: Database, itemId: Readonly<SQLWrapper>) {
  return [pageDiscarded(db, itemId), verificationDropped(db, itemId)] as const;
}

export function readingStopped(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  how: Readonly<{ answering?: number }> = {},
) {
  const { superseded, closed } = closeIntakeJobs(db, itemId, how);

  return [superseded, closed, ...resultsDiscarded(db, itemId)] as const;
}

export function readingRestarted(
  db: Database,
  itemId: number,
  { address, now }: Readonly<{ address: FreshAddress; now: number }>,
) {
  const item = sql`${itemId}`;
  const { superseded, closed } = closeIntakeJobs(db, item);
  const reopenedIfClosed = openingItemJob(db, {
    kind: "fetch",
    address,
    now,
    where: sql`${items.id} = ${itemId} and changes() > 0`,
  });

  return {
    writes: [superseded, closed, reopenedIfClosed, ...resultsDiscarded(db, item)] as const,
    opened: (resultOf: ResultOf) => resultOf(reopenedIfClosed),
  };
}
