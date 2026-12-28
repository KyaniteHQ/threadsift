import { VERIFY_INPUT } from "../../../core/contract/ai-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { taskAnswering } from "./bot-task-answering.ts";
import type { SampleTask } from "./bot-task-kinds.ts";
import { sendBotTask } from "./bot-task-send.ts";
import { startBotTask } from "./bot-task-start.ts";
import type { BotOwner, BotTaskStart } from "./bot-task-start.ts";

export async function sendVerificationDigest(
  ports: Pick<Ports, "db" | "crypto" | "network" | "secrets">,
  sample: SampleTask,
  owner: Readonly<BotOwner>,
  limits: Readonly<Pick<BotTaskStart, "deadlineMs" | "holds">>,
  signal: AbortSignal | null,
): Promise<number | null> {
  const started = await startBotTask(ports, owner, {
    kind: sample.kind,
    inputs: sample.prepareInput(VERIFY_INPUT),
    inputRevision: 1,
    context: null,
    ...limits,
  });
  if (started.kind !== "started") return null;

  const { task, token } = started;
  await sendBotTask(ports, { kind: taskAnswering(sample), task, token, claim: undefined, signal });
  return task.id;
}
