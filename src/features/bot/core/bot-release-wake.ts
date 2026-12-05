import { eq, exists, sql } from "drizzle-orm";

import {
  BOT_RELEASE_PREFIX,
  releaseNumber,
  releaseSortKey,
  verifyContext,
} from "../../../core/contract/bot-install-contract.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { holdsNoRestore } from "../../../core/kernel/restore-hold.ts";
import { scheduledRuns, threadsiftBot } from "../../../core/kernel/schema.ts";
import { grokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import { releaseDispatch } from "./bot-release-dispatch.ts";
import { sendVerificationDigest, VERIFY_START } from "./bot-verify-task.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

const PREFIX = "bot-release:";
const TAG = EXPECTED_BOT_RELEASE.tag;
const OBSERVED = PREFIX + releaseSortKey(TAG);
const CONTEXT = verifyContext(TAG);

async function checkRelease(ports: JobPorts): Promise<void> {
  const { db } = ports;
  const noNewerRelease = holdsNoRow(
    db,
    scheduledRuns,
    sql`${scheduledRuns.task} glob ${PREFIX + "*"} and ${scheduledRuns.task} > ${OBSERVED}`,
  );
  const now = Date.now();
  const dispatch = releaseDispatch(db, CONTEXT, now);
  const behind = sql`cast(substr(${threadsiftBot.version}, length(${BOT_RELEASE_PREFIX}) + 1) as integer) < ${releaseNumber(TAG)}`;
  const holds = exists(
    db
      .select({ id: threadsiftBot.id })
      .from(threadsiftBot)
      .where(
        sql`${behind} and ${noNewerRelease} and ${dispatch.available} and ${holdsNoRestore(db)}`,
      ),
  );
  const unseen = holdsNoRow(db, scheduledRuns, eq(scheduledRuns.task, OBSERVED));
  const [check] = await db
    .select({
      observe: sql<number>`${noNewerRelease} and ${unseen}`,
      send: sql<number>`${holds}`,
    })
    .from(sql`(select 1)`);

  if (check?.observe === 1) {
    await db.insert(scheduledRuns).values({ task: OBSERVED, lastRunAt: now }).onConflictDoNothing();
  }
  if (check?.send !== 1) return;
  if ((await grokBotConnection(ports)).kind !== "ready") return;

  await dispatch.supersede(holds);
  await sendVerificationDigest(ports, { ...VERIFY_START, context: CONTEXT, holds });
}

export function wakeBotForRelease(ports: JobPorts): Promise<void> {
  return bestEffort({ event: "bot-release-check-failed", fields: {} }, () => checkRelease(ports));
}
