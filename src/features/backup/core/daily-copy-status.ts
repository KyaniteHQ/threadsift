import { and, desc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { COPY_OVERDUE_MS } from "../../../core/contract/daily-copy-contract.ts";
import type { CopyProblem, DailyCopy } from "../../../core/contract/daily-copy-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import type { InstanceConfig } from "../../../core/contract/instance-config.ts";
import { isLongAgo } from "../../../core/contract/time-units.ts";
import { EXPORT_ENDED } from "../../../core/export-runs/export-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { keptLongEnough } from "../../../core/kernel/sql-expressions.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { inBucket, owedDeletion } from "./daily-copy-rules.ts";
import { zipSize } from "./export-zip.ts";

const PROBLEMS: Readonly<Record<ExportFailure, CopyProblem | null>> = {
  "copy-refused": "refused",
  "copy-not-restorable": "not-restorable",
  "record-refused": "not-restorable",
  "gave-up": "failed",
  "library-busy": "failed",
  "x-post-removed": "failed",
  cancelled: null,
  replaced: null,
};

function newestCopy(db: Database, bucketHolds: Readonly<SQL>, which: Readonly<SQL>) {
  return db
    .select()
    .from(exportRuns)
    .where(and(bucketHolds, which))
    .orderBy(desc(exportRuns.id))
    .limit(1);
}

export async function dailyCopyStatus(
  db: Database,
  { dailyCopy }: Readonly<InstanceConfig>,
  now: number,
): Promise<DailyCopy> {
  if (dailyCopy.kind === "none") return { state: "not-set-up", missing: dailyCopy.missing };

  const here = inBucket(dailyCopy);
  const owedLong = sql`${owedDeletion(dailyCopy, now)} and ${keptLongEnough(exportRuns.updatedAt, COPY_OVERDUE_MS, now)}`;
  const [[good], [ended], undeleted] = await db.batch([
    newestCopy(db, here, eq(exportRuns.copyState, "good")),
    newestCopy(db, here, EXPORT_ENDED),
    db.select({ id: exportRuns.id }).from(exportRuns).where(owedLong).limit(1),
  ] as const);
  const lastGood =
    good === undefined ? null : { at: good.finishedAt ?? good.createdAt, bytes: zipSize(good) };
  const failure = ended?.failure ?? null;

  return {
    state: "set-up",
    lastGood,
    problem: failure === null ? null : PROBLEMS[failure],
    overdue: lastGood !== null && isLongAgo(lastGood.at, COPY_OVERDUE_MS, now),
    undeleted: undeleted.length > 0,
  };
}
