import { z } from "zod";

import { acceptsAnswer } from "../../../core/kernel/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { describerOf } from "./bot-task-kinds.ts";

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

export async function readableTask(db: Database, task: Readonly<AiTaskRow>): Promise<TaskReading> {
  const describer = describerOf(task);

  if (describer === null) return { kind: "unsupported" };

  if (!(await guardHolds(db, acceptsAnswer(task)))) return { kind: "closed" };

  const described = describer.describe(task.context ?? "");

  if (described === null) return { kind: "unsupported" };

  return {
    kind: "open",
    task: { taskId: task.id, kind: task.kind, input: task.inputs, ...described },
  };
}
