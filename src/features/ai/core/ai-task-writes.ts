import type { SQLWrapper } from "drizzle-orm";

import { openedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type {
  AiTaskRow,
  GROK_BOT_EXECUTOR,
  TEXT_DROPPED,
} from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiConnection } from "../../../core/contract/ai-contract.ts";
import type { Provider } from "../../../core/contract/provider-families.ts";
import { spendCall } from "../../../core/jobs/job-single-call.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch } from "../../../core/library-hold/restore-hold.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";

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
      | "kind"
      | "inputRevision"
      | "attempts"
      | "deadline"
      | "model"
      | "itemId"
      | "jobId"
      | "callbackHash"
      | "context"
    >
  > & { readonly provider: Provider | null };

export async function insertTask(
  db: Database,
  task: Readonly<NewTask>,
  condition: Readonly<SQLWrapper>,
  spent: JobClaim | null = null,
) {
  const insert = openedAiTask(db, task);
  const written =
    spent === null
      ? await heldBatch(db, [insert] as const, condition)
      : await heldBatch(db, [insert, spendCall(db, spent)] as const, condition);
  return written?.[0][0] ?? null;
}
