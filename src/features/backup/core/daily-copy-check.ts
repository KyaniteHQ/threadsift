import { and, desc, eq, sql } from "drizzle-orm";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { HOUR_MS } from "../../../core/contract/time-units.ts";
import { copyGone } from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { claimingRun, notedRun } from "../../../core/jobs/scheduled-run.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { storedLength } from "./copy-bucket.ts";
import { COPY_HOLDS_SOMETHING, inBucket } from "./daily-copy-rules.ts";

const CHECK_TASK = "daily-copy-check";

export const COPY_GONE = "daily-copy-gone";

export async function checkNewestCopy(
  { db, network }: Pick<JobPorts, "db" | "network">,
  bucket: CopyBucket,
  now: number,
): Promise<void> {
  const good = and(inBucket(bucket), eq(exportRuns.copyState, "good"), COPY_HOLDS_SOMETHING);
  const claimed = await claimingRun(
    db,
    CHECK_TASK,
    now,
    HOUR_MS,
    sql`exists (select 1 from ${exportRuns} where ${good})`,
  );

  if (claimed.length === 0) return;

  const [newest] = await db
    .select({ id: exportRuns.id, url: exportRuns.copyUrl })
    .from(exportRuns)
    .where(good)
    .orderBy(desc(exportRuns.id))
    .limit(1);

  if (newest === undefined || newest.url === null) return;

  if ((await storedLength(network, bucket, newest.url)) !== null) return;

  report("daily-copy-gone", { exportId: newest.id });
  await db.batch([
    copyGone(db, newest.id),
    evenIfOvertaken(notedRun(db, COPY_GONE, now, sql`changes() > 0`)),
  ]);
}
