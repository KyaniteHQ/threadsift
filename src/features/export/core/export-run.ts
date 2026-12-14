import { and, eq } from "drizzle-orm";

import {
  NO_TALLY,
  isShownFailure,
  resumableTally,
  tallyOf,
} from "../../../core/contract/export-contract.ts";
import type { ExportStatus, ExportTally } from "../../../core/contract/export-contract.ts";
import { rowWithHighestId } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeRunJobs } from "../../../core/kernel/job-close.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { exportRuns } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import { removeExport } from "./export-cleanup.ts";
import { exportRootName } from "./export-format.ts";
import { endedExport } from "./export-job.ts";
import { STREAM_LIST } from "./export-records.ts";
import { storedZip, zipSize } from "./export-zip.ts";

function shown(run: Readonly<ExportRow>): boolean {
  return (
    run.state === "running" ||
    run.state === "ready" ||
    (run.state === "failed" && isShownFailure(run.failure))
  );
}

function pendingOf({
  pendingDigests,
  pendingPages,
  pendingCounts,
  replaced,
}: Readonly<ExportTally>) {
  if (pendingCounts === null) return { pendingDigests, pendingPages };

  const [digests, pages] = replaced.pendingChange;

  return {
    pendingDigests: pendingCounts[0] + digests > 0,
    pendingPages: pendingCounts[1] + pages > 0,
  };
}

function readyStatus(run: Readonly<ExportRow>): ExportStatus {
  const { id, createdAt } = run;

  if (run.finishedAt === null) {
    throw new Error(`Export ${String(id)} is ready with no end time`);
  }

  const tally = tallyOf(run);
  const { openItems, recordsOpenWork, replaced } = tally;

  return {
    state: "ready",
    id,
    createdAt,
    finishedAt: run.finishedAt,
    entries: run.entries,
    dataBytes: run.dataBytes,
    parts: run.parts,
    openItems: openItems - replaced.supersededOpen + replaced.openItems,
    recordsOpenWork,
    ...pendingOf(tally),
    zipBytes: zipSize(run),
    changedAfter: replaced.changedAfter,
  };
}

function openItemsRecorded({ list, openItems }: Readonly<ExportTally>): number {
  return list === STREAM_LIST ? openItems : 0;
}

export async function exportStatus(db: Database): Promise<ExportStatus> {
  const run = await rowWithHighestId(db, exportRuns);

  if (run === null || !shown(run)) return { state: "none" };

  const { id, createdAt } = run;

  switch (run.state) {
    case "running":
      return {
        state: "running",
        id,
        createdAt,
        entries: run.entries,
        dataBytes: run.dataBytes,
        parts: run.parts,
        openItems: openItemsRecorded(resumableTally(run) ?? NO_TALLY),
      };
    case "ready":
      return readyStatus(run);

    case "failed": {
      if (!isShownFailure(run.failure)) {
        throw new Error(`Export ${String(id)} failed with a reason the status never shows`);
      }

      return { state: "failed", id, createdAt, failure: run.failure };
    }

    case "removing":
    case "expired":
      return { state: "none" };
    default:
      return run.state satisfies never;
  }
}

type DeletedExport = "deleted" | "none";

export async function deleteExport(ports: JobPorts): Promise<DeletedExport> {
  const { db } = ports;
  const run = await rowWithHighestId(db, exportRuns);

  if (run === null || !shown(run)) return "none";

  if (run.state === "running") {
    const [stopped] = await db.batch([
      endedExport(db, eq(exportRuns.id, run.id), "cancelled").returning({ id: exportRuns.id }),
      closeRunJobs(db, "export", run.id),
    ]);

    if (stopped.length > 0) return "deleted";
  }

  await removeExport(ports, run.id);

  return "deleted";
}

interface ReadyExport {
  readonly keys: ReadonlyArray<string>;
  readonly size: number;
  readonly filename: string;
}

export async function readyExport(db: Database, id: number): Promise<ReadyExport | null> {
  const [run] = await db
    .select()
    .from(exportRuns)
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "ready")));

  if (run === undefined) return null;

  const stored = storedZip(run);

  return stored === null ? null : { ...stored, filename: `${exportRootName(run.createdAt)}.zip` };
}
