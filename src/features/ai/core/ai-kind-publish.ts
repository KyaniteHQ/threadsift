import { sql } from "drizzle-orm";

import { completedAiTask } from "../../../core/kernel/ai-task-rows.ts";
import { aiTaskRunning } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedOutcome } from "../../../core/kernel/guarded-outcome.ts";
import type { JobOutcome } from "../../../core/kernel/job-outcome.ts";
import type { AiKindDeclaration, Answered } from "./ai-kind-types.ts";

export async function publishedOutcome<Context, Result, Basis>(
  db: Database,
  declaration: Readonly<Pick<AiKindDeclaration<Context, Result, Basis>, "current" | "publish">>,
  answered: Readonly<Answered<Context, Result, Basis>>,
): Promise<JobOutcome> {
  const { taskId } = answered;
  const stored = await declaration.publish(db, answered);

  const running = sql`${declaration.current(answered.context)} and ${aiTaskRunning(taskId)}`;
  const guard = stored.also === undefined ? running : sql`${running} and ${stored.also}`;

  const guarded = guardedOutcome(db, guard, {
    taskId,
    writes: [
      ...stored.writes,
      completedAiTask(db, { taskId, result: stored.result ?? answered.result }),
    ],
  });

  const outcome =
    stored.continuation === undefined ? guarded : { ...guarded, continuation: stored.continuation };

  return stored.settle === undefined ? outcome : stored.settle(outcome);
}
