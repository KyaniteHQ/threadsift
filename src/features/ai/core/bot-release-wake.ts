import { exists, notExists, sql, and, eq, gt, isNotNull, lte, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { ANSWERED, UNSENT } from "../../../core/ai-tasks/ai-task-state.ts";
import { BOT_RELEASE_PREFIX, releaseNumber } from "../../../core/contract/bot-install-contract.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { grokBotSettings } from "../../../core/schema/grok-bot-tables.ts";
import { threadsiftBot, aiTasks } from "../../../core/schema/schema.ts";
import { botReachesRelease } from "./bot-release-ready.ts";
import type { SampleTask } from "./bot-task-kinds.ts";
import { wakeOwner, BOT_TASK_DEADLINE_MS } from "./bot-task-start.ts";
import type { BotTaskStart } from "./bot-task-start.ts";
import { sendVerificationDigest } from "./bot-verify-task.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

const LONGEST_WAIT_DOUBLINGS = 10;

function releaseDispatch(db: Database, release: number, now: number) {
  const dispatchCutoff = now + BOT_TASK_DEADLINE_MS - HOP_DEADLINE_MS;
  const sameRelease = sql`${eq(aiTasks.purpose, "release-wake")} and ${eq(aiTasks.release, release)}`;
  const available = holdsNoRow(
    db,
    aiTasks,
    sql`${sameRelease} and (${or(
      isNotNull(aiTasks.sentAt),
      ANSWERED,
      and(UNSENT, gt(aiTasks.deadline, dispatchCutoff)),
    )})`,
  );
  const refused = sql`${sameRelease} and ${aiTasks.state} = 'failed' and ${aiTasks.sentAt} is null and ${aiTasks.deadline} > ${BOT_TASK_DEADLINE_MS} + coalesce((select ${grokBotSettings.updatedAt} from ${grokBotSettings}), 0)`;
  const nextTry = sql`(select coalesce(max(${aiTasks.deadline}), 0) - ${BOT_TASK_DEADLINE_MS} - ${MINUTE_MS / 2} + ${MINUTE_MS} * (1 << min(count(*) - 1, ${LONGEST_WAIT_DOUBLINGS})) from ${aiTasks} where ${refused})`;
  return {
    available: sql`(${available} and ${nextTry} <= ${now})`,
    supersede: (holds: SQL) =>
      supersededTasks(
        db,
        sql`${sameRelease} and ${UNSENT} and ${lte(aiTasks.deadline, dispatchCutoff)} and ${holds}`,
      ),
  };
}

const RELEASE = releaseNumber(EXPECTED_BOT_RELEASE.tag);
const NEWEST_EXPECTED = sql`coalesce(${threadsiftBot.expectedRelease}, 0)`;
const REPORTED_RELEASE = sql`cast(substr(${threadsiftBot.version}, length(${BOT_RELEASE_PREFIX}) + 1) as integer)`;

function sendReleaseWake(
  ports: JobPorts,
  sample: SampleTask,
  limits: Readonly<Pick<BotTaskStart, "holds">>,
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
