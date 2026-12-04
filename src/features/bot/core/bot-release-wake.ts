import { eq, exists, sql } from "drizzle-orm";

import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { holdsNoRestore } from "../../../core/kernel/restore-hold.ts";
import { scheduledRuns, threadsiftBot } from "../../../core/kernel/schema.ts";
import { grokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import { sendVerificationDigest, VERIFY_START } from "./bot-verify-task.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

const PREFIX = "bot-release:";
const RELEASE_NUMBER = EXPECTED_BOT_RELEASE.tag.slice("bot-v".length);
const OBSERVED = PREFIX + RELEASE_NUMBER.padStart(9, "0");

const DISPATCH_CLAIM = `bot-update:${EXPECTED_BOT_RELEASE.tag}`;

async function checkRelease(ports: JobPorts): Promise<void> {
  const { db } = ports;
  const noNewerRelease = holdsNoRow(
    db,
    scheduledRuns,
    sql`${scheduledRuns.task} glob ${PREFIX + "*"} and ${scheduledRuns.task} > ${OBSERVED}`,
  );
  const unsent = holdsNoRow(db, scheduledRuns, eq(scheduledRuns.task, DISPATCH_CLAIM));
  const version = Number(RELEASE_NUMBER);
  const behind = sql`cast(substr(${threadsiftBot.version}, 6) as integer) < ${version}`;
  const holds = exists(
    db
      .select({ id: threadsiftBot.id })
      .from(threadsiftBot)
      .where(sql`${behind} and ${noNewerRelease} and ${unsent} and ${holdsNoRestore(db)}`),
  );
  const unseen = holdsNoRow(db, scheduledRuns, eq(scheduledRuns.task, OBSERVED));
  const [check] = await db
    .select({
      observe: sql<number>`${noNewerRelease} and ${unseen}`,
      send: sql<number>`${holds}`,
    })
    .from(sql`(select 1)`);
  const now = Date.now();

  if (check?.observe === 1) {
    await db.insert(scheduledRuns).values({ task: OBSERVED, lastRunAt: now }).onConflictDoNothing();
  }
  if (check?.send !== 1) return;
  if ((await grokBotConnection(ports)).kind !== "ready") return;

  await sendVerificationDigest(ports, {
    ...VERIFY_START,
    context: JSON.stringify({ verify: true, release: EXPECTED_BOT_RELEASE.tag }),
    holds,
    afterInsert: [db.insert(scheduledRuns).values({ task: DISPATCH_CLAIM, lastRunAt: now })],
  });
}

export function wakeBotForRelease(ports: JobPorts): Promise<void> {
  return bestEffort({ event: "bot-release-check-failed", fields: {} }, () => checkRelease(ports));
}
