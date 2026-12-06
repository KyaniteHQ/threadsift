import type { AiRefusal } from "../../../core/contract/ai-contract.ts";
import type { GrokBotTaskResult } from "../../../core/contract/grok-bot-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { verifyGrokBot } from "./bot-verify.ts";

type TestPorts = Pick<Ports, "db" | "ai" | "secrets" | "network" | "crypto">;

type TaskTest =
  | { readonly kind: "restoring" }
  | { readonly kind: "tested"; readonly result: GrokBotTaskResult };

const RESULT_OF_REFUSAL: Readonly<Partial<Record<AiRefusal, GrokBotTaskResult>>> = {
  "wrong-key": "wrong-key",
  unreachable: "unreachable",
  timeout: "timeout",
  refused: "refused",
  "not-configured": "not-configured",
  "secret-missing": "secret-missing",
  "provider-busy": "busy",
};

export async function testGrokBotTask(
  ports: Readonly<TestPorts>,
  signal: AbortSignal,
): Promise<TaskTest> {
  const verified = await verifyGrokBot(ports, signal);

  if (verified.kind === "restoring") return { kind: "restoring" };

  if (verified.kind === "done") return { kind: "tested", result: "ok" };

  return { kind: "tested", result: RESULT_OF_REFUSAL[verified.reason] ?? "bad-answer" };
}
