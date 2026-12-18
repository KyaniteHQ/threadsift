import { VERIFY_INPUT } from "../../../core/contract/ai-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { taskAnswering } from "../../ai/core/bot-task-answering.ts";
import { sendBotTask } from "../../ai/core/bot-task-send.ts";
import { startBotTask } from "../../ai/core/bot-task-start.ts";
import type { BotOwner, BotTaskStart } from "../../ai/core/bot-task-start.ts";
import { DIGEST_TASK } from "../../digest/core/digest-task.ts";

export const verifyAnswering = taskAnswering(DIGEST_TASK);

const VERIFY_START = {
  kind: DIGEST_TASK.kind,
  inputs: DIGEST_TASK.prepareInput(VERIFY_INPUT),
  inputRevision: 1,
  context: null,
} as const satisfies BotTaskStart;

export async function sendVerificationDigest(
  ports: Pick<Ports, "db" | "crypto" | "network" | "secrets">,
  owner: Readonly<BotOwner>,
  limits: Readonly<Pick<BotTaskStart, "deadlineMs" | "holds">>,
  signal?: AbortSignal,
): Promise<number | null> {
  const started = await startBotTask(ports, owner, { ...VERIFY_START, ...limits });
  if (started.kind !== "started") return null;

  const { task, token } = started;
  await sendBotTask(ports, { kind: verifyAnswering, task, token, claim: undefined, signal });
  return task.id;
}
