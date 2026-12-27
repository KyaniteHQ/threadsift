import { eq } from "drizzle-orm";

import { removeReplacedExport } from "../../../core/export-runs/export-removal.ts";
import { openedExport } from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { evenIfOvertaken, refusedBy } from "../../../core/kernel/guards.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { openingExportJob } from "./export-job.ts";

const ONE_LIVE_EXPORT = /UNIQUE constraint failed: (?:index 'exports_one_live'|exports\.)/u;

type StartedExport =
  | { readonly kind: "started"; readonly id: number }
  | { readonly kind: "running" }
  | Closed;

type Started =
  | Exclude<StartedExport, { readonly kind: "started" }>
  | (Extract<StartedExport, { readonly kind: "started" }> & {
      readonly replaced: ReadonlyArray<number>;
    });

async function started(ports: JobPorts, now: number): Promise<Started> {
  const { db } = ports;

  try {
    const written = await heldBatch(db, [
      ...evenIfOvertaken(openedExport(db, now)),
      openingExportJob(db, eq(exportRuns.state, "running")),
    ] as const);
    const [replaced, [run], [opened]] = written ?? [[], [], []];

    if (run === undefined || opened === undefined) {
      throw new Error("The export batch returned no row");
    }

    await enqueueRows(ports, [opened]);

    return { kind: "started", id: run.id, replaced: replaced.map(({ id }) => id) };
  } catch (error) {
    if (refusedBy(error, ONE_LIVE_EXPORT)) return { kind: "running" };

    throw error;
  }
}

export async function startExport(ports: JobPorts): Promise<StartedExport> {
  const outcome = await whileOpen(() => started(ports, Date.now()));

  if (isClosed(outcome) || outcome.kind !== "started") return outcome;

  await Promise.all(outcome.replaced.map((id) => removeReplacedExport(ports, id)));

  return { kind: "started", id: outcome.id };
}
