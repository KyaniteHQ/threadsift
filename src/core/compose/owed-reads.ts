import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  openingXReads,
  owedXRead,
  xReadSince,
  xReaderSaved,
} from "../../features/x/core/x-owed-reads.ts";
import { DAY_MS } from "../contract/time-units.ts";
import { digestOn } from "../digest-state/digest-stored.ts";
import { owedByProvider } from "../digest-state/digest-sweep.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { openingItemJob } from "../jobs/job-rows.ts";
import { OWED_DIGEST_TASK, OWED_X_TASK, claimingRun } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { heldBatch, whileOpen } from "../library-hold/restore-hold.ts";
import { digests, items, scheduledRuns } from "../schema/schema.ts";

interface Service {
  readonly task: string;
  readonly saved: SQLWrapper;
  readonly owed: SQL;
  readonly servedSince: (then: SQLWrapper) => SQL;
  readonly opening: (db: Database, where: SQL, now: number) => ReadonlyArray<BatchItem<"sqlite">>;
}

const X_READER: Service = {
  task: OWED_X_TASK,
  saved: xReaderSaved(),
  owed: owedXRead(),
  servedSince: xReadSince,
  opening: openingXReads,
};

const PROVIDER: Service = {
  task: OWED_DIGEST_TASK,
  saved: providerSet(),
  owed: owedByProvider(),
  servedSince: (then) =>
    sql`exists (select 1 from ${digests} join ${items} on ${digestOn("current")} where ${and(gte(digests.createdAt, then), isNotNull(digests.commentsRead))})`,
  opening: (db, where, now) => [openingItemJob(db, { kind: "digest", now, where })],
};

type SweepPorts = Readonly<Pick<JobPorts, "db" | "jobs">>;

function lastRunOf(task: string): SQL {
  return sql`(select ${scheduledRuns.lastRunAt} from ${scheduledRuns} where ${eq(scheduledRuns.task, task)})`;
}

async function sweepOwedBy(
  { db, jobs }: SweepPorts,
  { task, saved, owed, servedSince, opening }: Readonly<Service>,
  now: number,
): Promise<void> {
  const release = `${task}-release`;
  const claim = lastRunOf(task);

  const [released, claimed] = await db.batch([
    claimingRun(
      db,
      release,
      now,
      0,
      sql`${saved} and ${claim} > coalesce(${lastRunOf(release)}, 0) and ${servedSince(claim)}`,
    ),
    claimingRun(db, task, now, DAY_MS, saved),
  ]);

  if (released.length > 0) {
    await heldBatch(db, opening(db, owed, now));
  } else if (claimed.length > 0) {
    const [chosen] = await db
      .select({ id: items.id })
      .from(items)
      .where(owed)
      .orderBy(sql`random()`)
      .limit(1);

    await heldBatch(
      db,
      chosen === undefined
        ? [claimingRun(db, release, now, 0, sql`1`)]
        : opening(db, sql`${owed} and ${eq(items.id, chosen.id)}`, now),
    );
  } else return;

  jobs.wake();
}

export async function sweepOwedReads(ports: SweepPorts, now: number): Promise<void> {
  await whileOpen(async () => {
    await sweepOwedBy(ports, X_READER, now);
    await sweepOwedBy(ports, PROVIDER, now);
  });
}
