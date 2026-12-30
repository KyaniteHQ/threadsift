import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import type { ModelDigest } from "../../../core/contract/digest-schema.ts";
import type { IntakeJobKind, JobKindAbout } from "../../../core/contract/job-contract.ts";
import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import { taskAnswering } from "./bot-task-answering.ts";
import type { BotAnswering } from "./bot-task-answering.ts";

type WorkKind = Exclude<JobKindAbout<"item">, IntakeJobKind>;

export type SampleTask = AiTaskDefinition<ModelDigest>;

export interface BotTaskKinds {
  readonly work: Readonly<Record<WorkKind, BotAnswering>>;
  readonly intake: Pick<BotAnswering, "describe">;
  readonly sample: SampleTask;
}

type TaskLabel = Readonly<Pick<AiTaskRow, "kind" | "purpose">>;

function isWorkKind(work: BotTaskKinds["work"], kind: string): kind is WorkKind {
  return Object.hasOwn(work, kind);
}

export function kindForBot(kind: string): string {
  return kind === ("tidy" satisfies WorkKind) ? "proposals" : kind;
}

export function botKindOf(tasks: BotTaskKinds, { kind, purpose }: TaskLabel): BotAnswering | null {
  if (purpose !== "work") return taskAnswering(tasks.sample);

  return isWorkKind(tasks.work, kind) ? tasks.work[kind] : null;
}

export function describerOf(
  tasks: BotTaskKinds,
  task: TaskLabel,
): Pick<BotAnswering, "describe"> | null {
  return task.kind === X_INTAKE_TASK ? tasks.intake : botKindOf(tasks, task);
}
