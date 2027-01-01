import { and, eq } from "drizzle-orm";

import {
  EXPORT_KEEP_MS,
  incompleteFilesOf,
  isShownFailure,
  tallyOf,
} from "../../../core/contract/export-contract.ts";
import type { ExportStatus } from "../../../core/contract/export-contract.ts";
import { isLongAgo } from "../../../core/contract/time-units.ts";
import { removeExport } from "../../../core/export-runs/export-removal.ts";
import {
  OWN_EXPORT,
  endedExport,
  exportFailureDismissed,
} from "../../../core/export-runs/export-state.ts";
import { closeRunJobs } from "../../../core/jobs/job-close.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { rowWithHighestId } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { exportRootName } from "./export-format.ts";
import { namedItems } from "./export-refused-records.ts";
import { storedZip, zipSize } from "./export-zip.ts";
import type { StoredZip } from "./export-zip.ts";

function newestOwnExport(db: Database): Promise<ExportRow | null> {
  return rowWithHighestId(db, exportRuns, OWN_EXPORT);
}

function failedStatus({ id, failure, finishedAt }: Readonly<ExportRow>): ExportStatus {
  return isShownFailure(failure) && !isLongAgo(finishedAt ?? 0, EXPORT_KEEP_MS, Date.now())
    ? { state: "failed", id, failure }
    : { state: "none" };
}

async function readyStatus(db: Database, run: Readonly<ExportRow>): Promise<ExportStatus> {
  const { id } = run;
  const { unfinished, refused, stored } = tallyOf(run);

  if (unfinished === null) {
    throw new Error(`Export ${String(id)} is ready with no count of unfinished Items`);
  }

  const named = await namedItems(db, [...new Set([...refused.itemIds, ...stored.itemIds])]);

  return {
    state: "ready",
    id,
    entries: run.entries,
    openItems: unfinished.openItems,
    suppliedDigests: unfinished.suppliedDigests > 0,
    pendingPages: unfinished.pendingPages > 0,
    zipBytes: zipSize(run),
    directoryBytes: run.dirBytes,
    refusedRecords: refused.count,
    refusedItems: named.filter((item) => refused.itemIds.includes(item.id)),
    incompleteFiles: incompleteFilesOf(stored),
    incompleteItems: named.filter((item) => stored.itemIds.includes(item.id)),
  };
}

export async function exportStatus(db: Database): Promise<ExportStatus> {
  const run = await newestOwnExport(db);

  if (run === null) return { state: "none" };

  const { id } = run;

  switch (run.state) {
    case "running":
      return {
        state: "running",
        id,
        entries: run.entries,
        dataBytes: run.dataBytes,
        openItems: tallyOf(run).openItems,
      };
    case "ready":
      return readyStatus(db, run);

    case "failed":
    case "removing":
    case "expired":
      return failedStatus(run);
    default:
      return run.state satisfies never;
  }
}

type DeletedExport = "deleted" | "none";

export async function deleteExport(ports: JobPorts, id: number): Promise<DeletedExport> {
  const { db } = ports;
  const run = await newestOwnExport(db);

  if (run === null || run.id !== id) return "none";

  if (run.state === "running") {
    const [stopped] = await db.batch([
      endedExport(db, eq(exportRuns.id, run.id), "cancelled").returning({ id: exportRuns.id }),
      closeRunJobs(db, "export", run.id),
    ]);

    if (stopped.length > 0) return "deleted";
  } else if (run.state !== "ready" && failedStatus(run).state === "none") {
    return "none";
  }

  if (run.state !== "expired") await removeExport(ports, run.id);

  await exportFailureDismissed(db, run.id);

  return "deleted";
}

interface ReadyExport extends StoredZip {
  readonly filename: string;
}

export async function readyExport(db: Database, id: number): Promise<ReadyExport | null> {
  const [run] = await db
    .select()
    .from(exportRuns)
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "ready"), OWN_EXPORT));

  if (run === undefined) return null;

  const stored = storedZip(run);

  return stored === null ? null : { ...stored, filename: `${exportRootName(run.createdAt)}.zip` };
}
