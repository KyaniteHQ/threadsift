import { and, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { supersededTasks } from "../../../core/kernel/ai-task-rows.ts";
import { ANSWERED, UNSENT } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { aiTasks } from "../../../core/kernel/schema.ts";
import { BOT_TASK_DEADLINE_MS } from "../../ai/core/bot-task-start.ts";

export function releaseDispatch(db: Database, release: number, now: number) {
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
  return {
    available,
    supersede: (holds: SQL) =>
      supersededTasks(
        db,
        sql`${sameRelease} and ${UNSENT} and ${lte(aiTasks.deadline, dispatchCutoff)} and ${holds}`,
      ),
  };
}
