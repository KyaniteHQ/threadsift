import { sql } from "drizzle-orm";

import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { hasRunningTask, latestTaskTimedOut } from "../../ai/core/bot-task-rows.ts";

export function botFailureNote(jobId: number) {
  return sql<XReadNote | null>`(case ${latestTaskTimedOut(jobId, X_INTAKE_TASK)} when 1 then 'bot-timed-out' when 0 then 'bot-failed' end)`;
}

export function hasOpenIntakeTask(db: Database, jobId: number): Promise<boolean> {
  return hasRunningTask(db, jobId, X_INTAKE_TASK);
}
