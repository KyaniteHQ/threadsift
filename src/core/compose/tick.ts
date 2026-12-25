import { sql } from "drizzle-orm";

import { wakeBotForRelease } from "../../features/ai/core/bot-release-wake.ts";
import { mirrorVault } from "../../features/vault/core/vault-mirror.ts";
import { readXApiUsage } from "../../features/x/core/x-api-usage.ts";
import { runXCheck } from "../../features/x/core/x-check.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { claimingRun } from "../jobs/scheduled-run.ts";
import { SWEEP_TASK } from "../jobs/scheduled-run.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import { BOT_TASK_KINDS } from "./bot-kinds.ts";
import { cleanupInDemo } from "./sweep-cleanups.ts";
import { sweep } from "./sweep.ts";

const DEMO_CHECKS: ReadonlyArray<(ports: JobPorts) => Promise<void>> = [
  (ports) => runXCheck(ports, Date.now()),
  (ports) => cleanupInDemo(ports),
];

const TICK_SPACING_MS = 30_000;

async function demoTick(ports: JobPorts): Promise<void> {
  await Promise.all(DEMO_CHECKS.map((check) => check(ports)));
}

async function sweepWhenDue(ports: JobPorts): Promise<void> {
  const claimed = await claimingRun(ports.db, SWEEP_TASK, Date.now(), TICK_SPACING_MS, sql`true`);

  if (claimed.length > 0) {
    try {
      await sweep(ports);
    } finally {
      await bestEffort({ event: "vault-tick-failed", fields: {} }, () => mirrorVault(ports));
      await bestEffort({ event: "x-api-usage-failed", fields: {} }, () =>
        readXApiUsage(ports, Date.now()),
      );
      await bestEffort({ event: "x-check-failed", fields: {} }, () => runXCheck(ports, Date.now()));
    }
  }
}

export async function tick(ports: JobPorts): Promise<void> {
  const [swept] = await Promise.allSettled([
    sweepWhenDue(ports),
    wakeBotForRelease(ports, BOT_TASK_KINDS.sample),
  ]);
  if (swept.status === "rejected") throw swept.reason;
}

export function scheduledTick(ports: JobPorts): Promise<void> {
  return ports.config.demoMode ? demoTick(ports) : tick(ports);
}
