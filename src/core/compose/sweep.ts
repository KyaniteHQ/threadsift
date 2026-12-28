import { sweepConnectTransactions } from "../../features/ai/core/openrouter-connect.ts";
import { continueMerges } from "../../features/wiki/core/merge-accept.ts";
import { weeklyStages } from "../../features/wiki/core/proposal-kinds.ts";
import { sweepDigests } from "../digest-state/digest-sweep.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { logFailure, loggable } from "../kernel/failure-log.ts";
import { restoreHoldsLibrary } from "../library-hold/restore-hold.ts";
import { enqueueDue } from "./jobs.ts";
import { cleanupStages } from "./sweep-cleanups.ts";
import type { Stage } from "./sweep-cleanups.ts";

const SWEEP_LIMIT = 100;

function stagesOf(ports: JobPorts, now: number): ReadonlyArray<Stage> {
  return [
    ["enqueue", () => enqueueDue(ports, now, SWEEP_LIMIT)],
    [
      "connect",
      async () => {
        await sweepConnectTransactions(ports.db);
      },
    ],
    ["digests", () => sweepDigests(ports.db, now)],
    ...weeklyStages(ports, now),
    ["merges", () => continueMerges(ports)],
    ...cleanupStages(ports),
  ];
}

const WHILE_RESTORING: ReadonlySet<string> = new Set(["enqueue", "exports", "restores"]);

export async function sweep(ports: JobPorts): Promise<void> {
  let first: { readonly error: unknown } | undefined;

  const stages = stagesOf(ports, Date.now());

  const owed = (await restoreHoldsLibrary(ports.db))
    ? stages.filter(([name]) => WHILE_RESTORING.has(name))
    : stages;

  for (const [stage, run] of owed) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the stages run in order, and a failed stage must not skip the next.
      await run();
    } catch (error) {
      logFailure("sweep-stage-failed", { stage: loggable(stage) }, error);

      first ??= { error };
    }
  }

  if (first !== undefined) throw first.error;
}
