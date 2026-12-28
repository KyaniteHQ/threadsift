import type { SQLWrapper } from "drizzle-orm";

import { openedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type {
  AiTaskRow,
  GROK_BOT_EXECUTOR,
  TEXT_DROPPED,
} from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiConnection } from "../../../core/contract/ai-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch } from "../../../core/library-hold/restore-hold.ts";

export type TaskPurpose =
  | { readonly purpose: "work" | "verify"; readonly release: null }
  | { readonly purpose: "release-wake"; readonly release: number };

export const WORK = { purpose: "work", release: null } as const satisfies TaskPurpose;

export const VERIFICATION = { purpose: "verify", release: null } as const satisfies TaskPurpose;

type TextHolder =
  | { readonly executor: typeof GROK_BOT_EXECUTOR; readonly inputs: string }
  | ({ readonly executor: AiConnection["kind"] } & typeof TEXT_DROPPED);

export type NewTask = TaskPurpose &
  TextHolder &
  Readonly<
    Pick<
      AiTaskRow,
      "kind" | "inputRevision" | "deadline" | "itemId" | "jobId" | "callbackHash" | "context"
    >
  >;

export async function insertTask(
  db: Database,
  task: Readonly<NewTask>,
  condition: Readonly<SQLWrapper>,
) {
  const written = await heldBatch(db, [openedAiTask(db, task)] as const, condition);
  return written?.[0][0] ?? null;
}
