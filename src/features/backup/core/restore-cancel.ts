import { eq } from "drizzle-orm";

import { closeRunJobs } from "../../../core/jobs/job-close.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, guardedOpenings } from "../../../core/jobs/job-rows.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import { restoreChanges, restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { undoStarted, unwrittenCancelled, uploadCancelled } from "./restore-lifecycle.ts";
import { removeParts } from "./restore-parts.ts";
import { isNewestRestore, restoreById } from "./restore-state.ts";
import { openingRestoreJob } from "./restore-unit.ts";

type CancelledRestore =
  | { readonly kind: "cancelled" }
  | { readonly kind: "undoing" }
  | { readonly kind: "missing" }
  | { readonly kind: "superseded" }
  | { readonly kind: "finished" };

async function cancelledUpload(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<RestoreRow>,
) {
  const ended = await uploadCancelled(db, run);

  if (ended[0] !== undefined) await removeParts(files, ended[0]);

  return ended.length > 0;
}

async function cancelledUnwritten(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<RestoreRow>,
): Promise<boolean> {
  const { holds, write } = unwrittenCancelled(db, run.id);

  const written = await guardedBatch(db, holds, [
    write,
    closeRunJobs(db, "restore", run.id),
    db.delete(restoreChanges),
  ]);

  if (!written) return false;

  await removeParts(files, run);

  return true;
}

async function undoing(ports: JobPorts, id: number): Promise<boolean> {
  const { db } = ports;

  const { holds, write } = undoStarted(db, id);

  const opened = await guardedOpenings(db, holds, {
    before: [write, closeRunJobs(db, "restore", id)],
    opening: [openingRestoreJob(db, eq(restoreRuns.id, id))],
  });

  if (opened === null) return false;

  await enqueueRows(ports, opened);

  return true;
}

async function settledByCancel(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
): Promise<CancelledRestore> {
  if (!(await isNewestRestore(ports.db, run.id))) return { kind: "superseded" };

  if (await cancelledUnwritten(ports, run)) return { kind: "cancelled" };

  if (await undoing(ports, run.id)) return { kind: "undoing" };

  return run.state === "cancelling" ? { kind: "undoing" } : cancelRestore(ports, run.id);
}

export async function cancelRestore(ports: JobPorts, id: number): Promise<CancelledRestore> {
  const run = await restoreById(ports.db, id);

  if (run === null) return { kind: "missing" };

  switch (run.state) {
    case "done":
      return { kind: "finished" };
    case "cancelled":
      await removeParts(ports.files, run);

      return { kind: "cancelled" };
    case "uploading":
      return (await cancelledUpload(ports, run)) ? { kind: "cancelled" } : cancelRestore(ports, id);
    case "running":
    case "paused":
    case "cancelling":
    case "cancel-failed":
    case "failed":
      return settledByCancel(ports, run);
    default:
      return run.state satisfies never;
  }
}
