import { VERIFY_INPUT } from "../../../core/contract/ai-contract.ts";
import { VerifyContextSchema, verifyContext } from "../../../core/contract/bot-install-contract.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { botAnswering } from "../../ai/core/bot-task-answering.ts";
import { sendBotTask } from "../../ai/core/bot-task-send.ts";
import { startBotTask, VERIFY_OWNER } from "../../ai/core/bot-task-start.ts";
import type { BotTaskStart } from "../../ai/core/bot-task-start.ts";
import { DIGEST_TASK } from "../../digest/core/digest-task.ts";

export const verifyAnswering = botAnswering({
  context: VerifyContextSchema,
  task: () => DIGEST_TASK,
});

export function isVerifyContext(context: string | null): boolean {
  return parsedJson(VerifyContextSchema, context ?? "") !== null;
}

export const VERIFY_START: BotTaskStart = {
  kind: DIGEST_TASK.kind,
  inputs: DIGEST_TASK.prepareInput(VERIFY_INPUT),
  inputRevision: 1,
  context: verifyContext(),
};

export async function sendVerificationDigest(
  ports: Pick<Ports, "db" | "crypto" | "network" | "secrets">,
  start: BotTaskStart,
  signal?: AbortSignal,
): Promise<number | null> {
  const started = await startBotTask(ports, VERIFY_OWNER, start);
  if (started.kind !== "started") return null;

  const { task, token } = started;
  await sendBotTask(ports, { kind: verifyAnswering, task, token, claim: undefined, signal });
  return task.id;
}
