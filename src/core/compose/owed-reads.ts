import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { openingXReads, owedXRead, xReaderSaved } from "../../features/x/core/x-owed-reads.ts";
import { DAY_MS } from "../contract/time-units.ts";
import { owedByProvider } from "../digest-state/digest-sweep.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { hasOpenJob, openingItemJob } from "../jobs/job-rows.ts";
import { OWED_X_TASK, claimingRun, endedRuns } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { heldBatch, whileOpen } from "../library-hold/restore-hold.ts";
import { items, scheduledRuns } from "../schema/schema.ts";

interface Service {
  readonly task: string;
  readonly saved: SQLWrapper;
  readonly running: SQL;
  readonly owed: SQL;
  readonly stillFails: SQL;
  readonly opening: (db: Database, where: SQL, now: number) => ReadonlyArray<BatchItem<"sqlite">>;
}

const X_READER: Service = {
  task: OWED_X_TASK,
  saved: xReaderSaved(),
  running: hasOpenJob("fetch"),
  owed: owedXRead(),
  stillFails: sql`${items.xNote} is 'api-not-repeated'`,
  opening: openingXReads,
};

const PROVIDER: Service = {
  task: "owed-digest",
  saved: providerSet(),
  running: hasOpenJob("digest"),
  owed: owedByProvider(),
  stillFails: sql`${items.digestMarker} is 'provider-unset'`,
  opening: (db, where, now) => [openingItemJob(db, { kind: "digest", now, where })],
};

function probing({ task }: Readonly<Service>): SQL {
  return sql`${scheduledRuns.task} glob ${`${task}:*`}`;
}

function asked(db: Database, service: Readonly<Service>, now: number) {
  const { task, saved, running, owed, stillFails } = service;

  return [
    db
      .select({
        id: items.id,
        running: sql<boolean>`${running}`.mapWith(Boolean),
        answered:
          sql<boolean>`${items.id} is not null and (${owed}) is not true and not ${stillFails}`.mapWith(
            Boolean,
          ),
      })
      .from(scheduledRuns)
      .leftJoin(
        items,
        sql`${items.id} = cast(substr(${scheduledRuns.task}, ${task.length + 2}) as integer)`,
      )
      .where(probing(service)),
    claimingRun(
      db,
      task,
      now,
      DAY_MS,
      sql`${saved} and ${holdsNoRow(db, scheduledRuns, probing(service))}`,
    ),
  ] as const;
}

type SweepPorts = Readonly<Pick<JobPorts, "db" | "jobs">>;

type Asked = ReturnType<typeof asked>;

async function probeOpened(
  { db, jobs }: SweepPorts,
  { task, owed, opening }: Readonly<Service>,
  now: number,
): Promise<void> {
  const [picked] = await db
    .select({ id: items.id })
    .from(items)
    .where(owed)
    .orderBy(sql`random()`)
    .limit(1);

  if (picked === undefined) return;

  await heldBatch(db, [
    ...opening(db, sql`${owed} and ${eq(items.id, picked.id)}`, now),
    claimingRun(db, `${task}:${String(picked.id)}`, now, 0, sql`1`),
  ]);
  jobs.wake();
}

async function followed(
  ports: SweepPorts,
  service: Readonly<Service>,
  [probe]: Awaited<Asked[0]>,
  claimed: Awaited<Asked[1]>,
  now: number,
): Promise<void> {
  const { db, jobs } = ports;

  if (claimed.length > 0) {
    await probeOpened(ports, service, now);
  } else if (probe !== undefined && !probe.running) {
    await heldBatch(db, [
      endedRuns(db, probing(service)),
      ...(probe.answered ? service.opening(db, service.owed, now) : []),
    ]);
    jobs.wake();
  }
}

export async function sweepOwedReads(ports: SweepPorts, now: number): Promise<void> {
  const { db } = ports;
  const [xProbe, xClaimed, digestProbe, digestClaimed] = await db.batch([
    ...asked(db, X_READER, now),
    ...asked(db, PROVIDER, now),
  ] as const);

  await whileOpen(async () => {
    await followed(ports, X_READER, xProbe, xClaimed, now);
    await followed(ports, PROVIDER, digestProbe, digestClaimed, now);
  });
}
