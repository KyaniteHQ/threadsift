import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { entering } from "../../../core/contract/restore-contract.ts";
import { closeRunJobs } from "../../../core/jobs/job-close.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, guardedOpenings } from "../../../core/jobs/job-rows.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import {
  NEWEST_RESTORE,
  UNWRITTEN_RESTORE,
  UNDOABLE_RESTORE,
  UNDOING_RESTORE,
} from "../../../core/library-hold/restore-hold.ts";
import { restoreChanges, restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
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
  const { id } = run;
  const now = Date.now();

  const ended = await db
    .update(restoreRuns)
    .set({ state: "cancelled", finishedAt: now, updatedAt: now })
    .where(
      and(
        eq(restoreRuns.id, id),
        eq(restoreRuns.createdAt, run.createdAt),
        eq(restoreRuns.state, "uploading"),
      ),
    )
    .returning();

  if (ended[0] !== undefined) await removeParts(files, ended[0]);

  return ended.length > 0;
}

function cancelScope(id: number, standing: SQL) {
  const waiting = sql`${restoreRuns.id} = ${id} and ${NEWEST_RESTORE} and ${standing}`;

  return { waiting, held: sql`exists (select 1 from ${restoreRuns} where ${waiting})` };
}

async function cancelledUnwritten(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<RestoreRow>,
): Promise<boolean> {
  const { id } = run;
  const now = Date.now();

  const { waiting, held } = cancelScope(id, UNWRITTEN_RESTORE);

  const written = await guardedBatch(db, held, [
    db
      .update(restoreRuns)
      .set({ state: "cancelled", failure: null, finishedAt: now, updatedAt: now })
      .where(waiting),
    closeRunJobs(db, "restore", id),
    db.delete(restoreChanges),
  ]);

  if (!written) return false;

  await removeParts(files, run);

  return true;
}

async function undoing(ports: JobPorts, id: number): Promise<boolean> {
  const { db } = ports;

  const { waiting, held } = cancelScope(id, UNDOABLE_RESTORE);

  const opened = await guardedOpenings(db, held, {
    before: [
      db
        .update(restoreRuns)
        .set({
          state: "cancelling",
          ...entering("undoing"),
          failure: null,
          updatedAt: Date.now(),
        })
        .where(waiting),
      closeRunJobs(db, "restore", id),
    ],
    opening: [openingRestoreJob(db, sql`${restoreRuns.id} = ${id} and ${UNDOING_RESTORE}`)],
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
