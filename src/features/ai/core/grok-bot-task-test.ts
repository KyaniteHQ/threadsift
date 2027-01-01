import { SETTINGS_CHANGED } from "../../../core/contract/ai-contract.ts";
import type { GrokBotTaskResult } from "../../../core/contract/grok-bot-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { SampleTask } from "./bot-task-kinds.ts";
import type { BotVerdict } from "./bot-verify-wait.ts";
import { verifyGrokBot } from "./bot-verify.ts";

type TestPorts = Pick<Ports, "db" | "ai" | "secrets" | "network" | "crypto">;

type TaskTest =
  | { readonly kind: "restoring" }
  | { readonly kind: "tested"; readonly result: GrokBotTaskResult };

const RESULT_OF_REFUSAL = {
  "wrong-key": "wrong-key",
  unreachable: "unreachable",
  timeout: "timeout",
  refused: "refused",
  "not-configured": "not-configured",
  "secret-missing": "secret-missing",
  "no-json": "bad-answer",
  "bot-error": "bot-error",
  "bot-busy": "busy",
} as const satisfies Readonly<
  Record<Extract<BotVerdict, { kind: "refused" }>["reason"], GrokBotTaskResult>
>;

function resultOf(verdict: Readonly<BotVerdict>): GrokBotTaskResult {
  switch (verdict.kind) {
    case "done":
      return "ok";
    case "refused":
      return RESULT_OF_REFUSAL[verdict.reason];
    case "send-timeout":
      return "send-timeout";
    case "rejected-answer":
      return "bad-answer";
    case SETTINGS_CHANGED:
      return SETTINGS_CHANGED;
    default:
      return verdict satisfies never;
  }
}

export async function testGrokBotTask(
  ports: Readonly<TestPorts>,
  sample: SampleTask,
  signal: AbortSignal,
): Promise<TaskTest> {
  const verdict = await verifyGrokBot(ports, sample, signal);

  return verdict.kind === "restoring"
    ? { kind: "restoring" }
    : { kind: "tested", result: resultOf(verdict) };
}
