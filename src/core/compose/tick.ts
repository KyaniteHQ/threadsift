import { sql } from "drizzle-orm";

import { wakeBotForRelease } from "../../features/ai/core/bot-release-wake.ts";
import { runDailyCopy } from "../../features/backup/core/daily-copy.ts";
import { makeOwedPicture } from "../../features/item/core/made-picture.ts";
import { rebuildSearch } from "../../features/item/core/search-reindex.ts";
import { checkTexts } from "../../features/item/core/text-check.ts";
import { readXApiUsage } from "../../features/x/core/x-api-usage.ts";
import { runXCheck } from "../../features/x/core/x-check.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { SWEEP_TASK, claimingRun } from "../jobs/scheduled-run.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import { BOT_TASK_KINDS } from "./bot-kinds.ts";
import { cleanFiles } from "./file-cleanup.ts";
import { sweep } from "./sweep.ts";

const TICK_SPACING_MS = 30_000;

async function demoTick(ports: JobPorts): Promise<void> {
  await Promise.all([runXCheck(ports, Date.now()), cleanFiles(ports)]);
}

async function sweepWhenDue(ports: JobPorts): Promise<void> {
  const claimed = await claimingRun(ports.db, SWEEP_TASK, Date.now(), TICK_SPACING_MS, sql`true`);

  if (claimed.length > 0) {
    try {
      await sweep(ports);
    } finally {
      await bestEffort({ event: "x-api-usage-failed", fields: {} }, () =>
        readXApiUsage(ports, Date.now()),
      );
      await bestEffort({ event: "x-check-failed", fields: {} }, () => runXCheck(ports, Date.now()));
      await bestEffort({ event: "daily-copy-failed", fields: {} }, () =>
        runDailyCopy(ports, Date.now()),
      );
      await bestEffort({ event: "text-check-failed", fields: {} }, () =>
        checkTexts(ports, Date.now()),
      );
      await bestEffort({ event: "search-index-failed", fields: {} }, () =>
        rebuildSearch(ports, Date.now()),
      );
      await bestEffort({ event: "picture-failed", fields: {} }, () =>
        makeOwedPicture(ports, Date.now()),
      );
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
