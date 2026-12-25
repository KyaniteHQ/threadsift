import { exists, notExists, sql } from "drizzle-orm";

import { BOT_RELEASE_PREFIX, releaseNumber } from "../../../core/contract/bot-install-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { threadsiftBot } from "../../../core/schema/schema.ts";
import { releaseDispatch } from "./bot-release-dispatch.ts";
import { botReachesRelease } from "./bot-release-ready.ts";
import type { SampleTask } from "./bot-task-kinds.ts";
import { wakeOwner } from "./bot-task-start.ts";
import type { BotTaskStart } from "./bot-task-start.ts";
import { sendVerificationDigest } from "./bot-verify-task.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

const RELEASE = releaseNumber(EXPECTED_BOT_RELEASE.tag);
const NEWEST_EXPECTED = sql`coalesce(${threadsiftBot.expectedRelease}, 0)`;
const REPORTED_RELEASE = sql`cast(substr(${threadsiftBot.version}, length(${BOT_RELEASE_PREFIX}) + 1) as integer)`;

export function sendReleaseWake(
  ports: JobPorts,
  sample: SampleTask,
  limits: Readonly<Pick<BotTaskStart, "holds">> = {},
): Promise<number | null> {
  return sendVerificationDigest(ports, sample, wakeOwner(RELEASE), limits);
}

async function checkRelease(ports: JobPorts, sample: SampleTask): Promise<void> {
  const { db } = ports;
  const dispatch = releaseDispatch(db, RELEASE, Date.now());
  const holds = exists(
    db
      .select({ id: threadsiftBot.id })
      .from(threadsiftBot)
      .where(
        sql`${REPORTED_RELEASE} < ${RELEASE} and ${NEWEST_EXPECTED} <= ${RELEASE} and ${dispatch.available} and ${holdsNoRestore(db)}`,
      ),
  );
  const expectsThisOrNewer = db
    .select({ id: threadsiftBot.id })
    .from(threadsiftBot)
    .where(sql`${NEWEST_EXPECTED} >= ${RELEASE}`);
  const [check] = await db
    .select({
      observe: sql<number>`${notExists(expectsThisOrNewer)}`,
      send: sql<number>`${holds}`,
    })
    .from(sql`(select 1)`);

  if (check?.observe === 1) {
    await db
      .insert(threadsiftBot)
      .values({ id: 1, expectedRelease: RELEASE })
      .onConflictDoUpdate({
        target: threadsiftBot.id,
        set: { expectedRelease: RELEASE },
        setWhere: sql`${NEWEST_EXPECTED} < ${RELEASE}`,
      });
  }
  if (check?.send !== 1) return;
  if (!(await botReachesRelease(ports))) return;

  await dispatch.supersede(holds);
  await sendReleaseWake(ports, sample, { holds });
}

export function wakeBotForRelease(ports: JobPorts, sample: SampleTask): Promise<void> {
  return bestEffort({ event: "bot-release-check-failed", fields: {} }, () =>
    checkRelease(ports, sample),
  );
}
