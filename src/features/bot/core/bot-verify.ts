import { VERIFY_DEADLINE_MS } from "../../../core/contract/grok-bot-contract.ts";
import { hasKind } from "../../../core/contract/provider-families.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { loadAiConfig } from "../../ai/core/ai-load.ts";
import { VERIFY_START, sendVerificationDigest } from "./bot-verify-task.ts";
import { asVerified, awaitVerifiedDigest } from "./bot-verify-wait.ts";
import type { BotVerdict, Verified } from "./bot-verify-wait.ts";
import { verifyAi } from "./verify-model.ts";

type VerifyPorts = Pick<Ports, "db" | "ai" | "secrets" | "network" | "crypto">;

async function verifiedByBot(ports: VerifyPorts, signal: AbortSignal): Promise<BotVerdict> {
  const taskId = await sendVerificationDigest(
    ports,
    { ...VERIFY_START, deadlineMs: VERIFY_DEADLINE_MS },
    signal,
  );
  return taskId === null
    ? { kind: "queue-full" }
    : awaitVerifiedDigest(ports.db, { taskId, signal });
}

export function verifyGrokBot(
  ports: VerifyPorts,
  signal: AbortSignal,
): Promise<BotVerdict | Closed> {
  return whileOpen(() => verifiedByBot(ports, signal));
}

export function verifyProvider(
  ports: VerifyPorts,
  signal: AbortSignal,
): Promise<Verified | Closed> {
  return whileOpen(async () => {
    const ai = await loadAiConfig(ports);

    return ai.readiness === "ready" && hasKind("bot", ai)
      ? asVerified(await verifiedByBot(ports, signal))
      : verifyAi(ports, ai, signal);
  });
}
