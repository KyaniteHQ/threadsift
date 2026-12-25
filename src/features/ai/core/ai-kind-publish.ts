import { sql } from "drizzle-orm";

import { completedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { AiKindDeclaration, Answered } from "./ai-kind-types.ts";
import { aiTaskRunning } from "./ai-task-progress.ts";
import { storedOutcome } from "./guarded-outcome.ts";

export async function publishedOutcome<Context, Result, Basis>(
  db: Database,
  declaration: Readonly<Pick<AiKindDeclaration<Context, Result, Basis>, "current" | "publish">>,
  answered: Readonly<Answered<Context, Result, Basis>>,
): Promise<JobOutcome> {
  const { taskId } = answered;
  const stored = await declaration.publish(db, answered);

  return storedOutcome(db, stored, {
    current: sql`${declaration.current(answered.context)} and ${aiTaskRunning(taskId)}`,
    taskId,
    closing: [completedAiTask(db, { taskId, result: stored.result ?? answered.result })],
  });
}
