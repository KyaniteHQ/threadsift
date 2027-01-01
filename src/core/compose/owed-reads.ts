import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  openingXReads,
  owedXRead,
  xReadSince,
  xReaderSaved,
} from "../../features/x/core/x-owed-reads.ts";
import { openedXReaders, xReaderReads } from "../../features/x/core/x-reader.ts";
import type { OpenedXReaders } from "../../features/x/core/x-reader.ts";
import { DAY_MS } from "../contract/time-units.ts";
import { digestOn } from "../digest-state/digest-stored.ts";
import { owedByProvider } from "../digest-state/digest-sweep.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { openingItemJob } from "../jobs/job-rows.ts";
import {
  OWED_DIGEST_TASK,
  OWED_X_TASK,
  claimingRun,
  endedRuns,
  lastRunOf,
} from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { grokBotChosen, providerSet } from "../kernel/provider-saved.ts";
import { among } from "../kernel/sql-expressions.ts";
import { heldBatch, whileOpen } from "../library-hold/restore-hold.ts";
import { digests, items, scheduledRuns } from "../schema/schema.ts";

interface Service {
  readonly task: typeof OWED_DIGEST_TASK | typeof OWED_X_TASK;
  readonly saved: SQLWrapper;
  readonly owed: SQL;
  readonly keyUnopened: (readers: OpenedXReaders, botProvides: boolean) => boolean;
  readonly servedSince: (then: SQLWrapper) => SQL;
  readonly opening: (db: Database, where: SQL, now: number) => ReadonlyArray<BatchItem<"sqlite">>;
}

const X_READER: Service = {
  task: OWED_X_TASK,
  saved: xReaderSaved(),
  owed: owedXRead(),
  keyUnopened: ({ keyUnopened }) => keyUnopened,
  servedSince: xReadSince,
  opening: openingXReads,
};

const PROVIDER: Service = {
  task: OWED_DIGEST_TASK,
  saved: providerSet(),
  owed: owedByProvider(),
  keyUnopened: ({ bot }, botProvides) => botProvides && bot?.key === null,
  servedSince: (then) =>
    sql`exists (select 1 from ${digests} join ${items} on ${digestOn("current")} where ${and(gte(digests.createdAt, then), isNotNull(digests.commentsRead))})`,
  opening: (db, where, now) => [openingItemJob(db, { kind: "digest", now, where })],
};

type SweepPorts = Readonly<Pick<JobPorts, "db" | "jobs" | "secrets">>;

async function sweepOwedBy(
  { db, jobs, secrets }: SweepPorts,
  { task, saved, owed, keyUnopened, servedSince, opening }: Readonly<Service>,
  now: number,
): Promise<ReadonlyArray<string>> {
  const release = `${task}-release`;
  const claim = lastRunOf(task);

  const [released, claimed, [provider], ...readers] = await db.batch([
    claimingRun(
      db,
      release,
      now,
      0,
      sql`case when ${saved} and ${claim} > coalesce(${lastRunOf(release)}, 0) then ${servedSince(claim)} else 0 end`,
    ),
    claimingRun(db, task, now, DAY_MS, saved),
    db
      .select({ isBot: sql<boolean>`${grokBotChosen()}`.mapWith(Boolean).as("is_bot") })
      .from(sql`(select 1) as one`),
    ...xReaderReads(db),
  ]);

  if (keyUnopened(await openedXReaders(secrets, readers), provider?.isBot === true)) {
    return released.length > 0 && claimed.length === 0 ? [release] : [task, release];
  }

  if (released.length > 0) {
    await evenIfOvertaken(heldBatch(db, opening(db, owed, now)));
  } else if (claimed.length > 0) {
    const [chosen] = await db
      .select({ id: items.id })
      .from(items)
      .where(owed)
      .orderBy(sql`random()`)
      .limit(1);

    await evenIfOvertaken(
      heldBatch(
        db,
        chosen === undefined
          ? [claimingRun(db, release, now, 0, sql`1`)]
          : opening(db, sql`${owed} and ${eq(items.id, chosen.id)}`, now),
      ),
    );
  } else return [];

  jobs.wake();

  return [];
}

export async function sweepOwedReads(ports: SweepPorts, now: number): Promise<void> {
  await whileOpen(async () => {
    const givenBack = [
      ...(await sweepOwedBy(ports, X_READER, now)),
      ...(await sweepOwedBy(ports, PROVIDER, now)),
    ];

    if (givenBack.length > 0) {
      await evenIfOvertaken(endedRuns(ports.db, among(scheduledRuns.task, givenBack)));
    }
  });
}
