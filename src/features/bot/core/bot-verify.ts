import { refusedAi } from "../../../core/contract/ai-contract.ts";
import { VERIFY_DEADLINE_MS } from "../../../core/contract/grok-bot-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/provider-families.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { type Closed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { loadAiConfig } from "../../ai/core/ai-load.ts";
import { VERIFY_START, sendVerificationDigest } from "./bot-verify-task.ts";
import { type Verified, awaitVerifiedDigest } from "./bot-verify-wait.ts";
import { verifyAi } from "./verify-model.ts";

type VerifyPorts = Pick<Ports, "db" | "ai" | "secrets" | "network" | "crypto">;

async function verifiedByBot(ports: VerifyPorts, signal: AbortSignal): Promise<Verified> {
  const taskId = await sendVerificationDigest(
    ports,
    { ...VERIFY_START, deadlineMs: VERIFY_DEADLINE_MS },
    signal,
  );
  return taskId === null
    ? refusedAi("provider-busy")
    : awaitVerifiedDigest(ports.db, { taskId, signal });
}

export function verifyGrokBot(ports: VerifyPorts, signal: AbortSignal): Promise<Verified | Closed> {
  return whileOpen(() => verifiedByBot(ports, signal));
}

export function verifyProvider(
  ports: VerifyPorts,
  signal: AbortSignal,
): Promise<Verified | Closed> {
  return whileOpen(async () => {
    const ai = await loadAiConfig(ports);

    return ai.state === GROK_BOT_PROVIDER
      ? verifiedByBot(ports, signal)
      : verifyAi(ports, ai, signal);
  });
}
