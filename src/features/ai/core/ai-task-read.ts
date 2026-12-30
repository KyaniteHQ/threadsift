import { z } from "zod";

import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { acceptsAnswer } from "./ai-task-progress.ts";
import { describerOf, kindForBot } from "./bot-task-kinds.ts";
import type { BotTaskKinds } from "./bot-task-kinds.ts";

export const TaskReadSchema = z.strictObject({
  taskId: z.number().int().positive(),
  kind: z.string(),
  instructions: z.string(),
  input: z.string(),
  schema: z.record(z.string(), z.unknown()),
});

type TaskRead = z.output<typeof TaskReadSchema>;

type TaskReading =
  | { readonly kind: "open"; readonly task: TaskRead }
  | { readonly kind: "unsupported" }
  | { readonly kind: "closed" };

export async function readableTask(
  db: Database,
  tasks: BotTaskKinds,
  task: Readonly<AiTaskRow>,
): Promise<TaskReading> {
  if (!(await guardHolds(db, acceptsAnswer(task)))) return { kind: "closed" };

  const described = describerOf(tasks, task)?.describe(task.context ?? "") ?? null;

  if (described === null) return { kind: "unsupported" };

  return {
    kind: "open",
    task: { taskId: task.id, kind: kindForBot(task.kind), input: task.inputs, ...described },
  };
}
