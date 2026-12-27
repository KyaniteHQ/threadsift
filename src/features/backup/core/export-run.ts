import { and, eq } from "drizzle-orm";

import {
  NO_TALLY,
  isShownFailure,
  resumableTally,
  tallyOf,
} from "../../../core/contract/export-contract.ts";
import type { ExportStatus, ExportTally } from "../../../core/contract/export-contract.ts";
import { removeExport } from "../../../core/export-runs/export-removal.ts";
import { endedExport } from "../../../core/export-runs/export-state.ts";
import { closeRunJobs } from "../../../core/jobs/job-close.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { rowWithHighestId } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { titledItems } from "../../item/core/digest-reads.ts";
import { exportRootName } from "./export-format.ts";
import { STREAM_LIST } from "./export-records.ts";
import { storedZip, zipSize } from "./export-zip.ts";
import type { StoredZip } from "./export-zip.ts";

function shown(run: Readonly<ExportRow>): boolean {
  return (
    run.state === "running" ||
    run.state === "ready" ||
    (run.state === "failed" && isShownFailure(run.failure))
  );
}

async function readyStatus(db: Database, run: Readonly<ExportRow>): Promise<ExportStatus> {
  const { id, createdAt } = run;
  const { unfinished, refused } = tallyOf(run);

  if (run.finishedAt === null || unfinished === null) {
    throw new Error(
      `Export ${String(id)} is ready with no end time or no count of unfinished Items`,
    );
  }

  return {
    state: "ready",
    id,
    createdAt,
    finishedAt: run.finishedAt,
    entries: run.entries,
    dataBytes: run.dataBytes,
    parts: run.parts,
    openItems: unfinished.openItems,
    suppliedDigests: unfinished.suppliedDigests > 0,
    pendingPages: unfinished.pendingPages > 0,
    zipBytes: zipSize(run),
    directoryBytes: run.dirBytes,
    refusedRecords: refused.count,
    refusedItems: refused.itemIds.length === 0 ? [] : await titledItems(db, refused.itemIds),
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
      return readyStatus(db, run);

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

export async function deleteExport(ports: JobPorts, id?: number): Promise<DeletedExport> {
  const { db } = ports;
  const run = await rowWithHighestId(db, exportRuns);

  if (run === null || !shown(run) || (id !== undefined && run.id !== id)) return "none";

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

interface ReadyExport extends StoredZip {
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
