import { leftoverTextsCleared } from "../ai-tasks/ai-task-text.ts";
import { HOUR_MS } from "../contract/time-units.ts";
import { claimingRun } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { heldBatch, holdsNoRestore, whileOpen } from "../library-hold/restore-hold.ts";

const SENT_TEXT_TASK = "sent-text";

const ROWS_PER_RUN = 500;

export async function cleanSentTexts(db: Database, now: number): Promise<void> {
  const claimed = await claimingRun(db, SENT_TEXT_TASK, now, HOUR_MS, holdsNoRestore(db));

  if (claimed.length === 0) return;

  await whileOpen(() => heldBatch(db, [leftoverTextsCleared(db, ROWS_PER_RUN)] as const));
}
