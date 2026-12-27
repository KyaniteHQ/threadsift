import { sql } from "drizzle-orm";

import { refusedAi } from "../../../core/contract/ai-contract.ts";
import { VERIFY_DEADLINE_MS } from "../../../core/contract/grok-bot-contract.ts";
import { hasKind } from "../../../core/contract/provider-families.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { loadAiConfig } from "./ai-load.ts";
import type { SampleTask } from "./bot-task-kinds.ts";
import { VERIFY_OWNER } from "./bot-task-start.ts";
import { sendVerificationDigest } from "./bot-verify-task.ts";
import { asVerified, awaitVerifiedDigest } from "./bot-verify-wait.ts";
import type { BotVerdict, Verified } from "./bot-verify-wait.ts";
import { verifyAi } from "./verify-model.ts";

type VerifyPorts = Pick<Ports, "db" | "ai" | "secrets" | "network" | "crypto">;

async function verifiedByBot(
  ports: VerifyPorts,
  sample: SampleTask,
  signal: AbortSignal,
): Promise<BotVerdict> {
  const taskId = await sendVerificationDigest(
    ports,
    sample,
    VERIFY_OWNER,
    { deadlineMs: VERIFY_DEADLINE_MS, holds: evenIfOvertaken(sql`1`) },
    signal,
  );

  if (taskId === null) return refusedAi("bot-busy");

  return awaitVerifiedDigest(ports.db, { taskId, signal });
}

export function verifyGrokBot(
  ports: VerifyPorts,
  sample: SampleTask,
  signal: AbortSignal,
): Promise<BotVerdict | Closed> {
  return whileOpen(() => verifiedByBot(ports, sample, signal));
}

export function verifyProvider(
  ports: VerifyPorts,
  sample: SampleTask,
  signal: AbortSignal,
): Promise<Verified | Closed> {
  return whileOpen(async () => {
    const ai = await loadAiConfig(ports);

    return ai.readiness === "ready" && hasKind("bot", ai)
      ? asVerified(await verifiedByBot(ports, sample, signal))
      : verifyAi(ports, ai, sample, signal);
  });
}
