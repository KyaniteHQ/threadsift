import { eq, sql } from "drizzle-orm";

import { entering } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedWrite } from "../../../core/kernel/guards.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { fencedVaultAfter, vaultIdleAt } from "../../vault/core/vault-state.ts";
import { sameUpload } from "./restore-manifest.ts";
import { clearedAtStart, endedOverEntryLimit } from "./restore-start-clearing.ts";
import {
  EMPTY_LIBRARY,
  KEPT_FOR_RESUME,
  holdsEveryPart,
  isNewestRestore,
  keepsEveryPart,
  libraryIsEmpty,
  restoreById,
  startedByOlderVersion,
} from "./restore-state.ts";
import { openingRestoreJob } from "./restore-unit.ts";

type StartedRestore =
  | { readonly kind: "started" }
  | { readonly kind: "missing" }
  | { readonly kind: "older-version" }
  | { readonly kind: "not-uploading" }
  | { readonly kind: "library-not-empty" }
  | { readonly kind: "vault-busy" }
  | { readonly kind: "incomplete-upload" }
  | { readonly kind: "too-many-entries" };

type ResumedRestore =
  | { readonly kind: "resumed" }
  | { readonly kind: "missing" }
  | { readonly kind: "superseded" }
  | { readonly kind: "older-version" }
  | { readonly kind: "not-resumable" }
  | { readonly kind: "incomplete-upload" };

function opened(db: Database, run: Readonly<RestoreRow>) {
  const now = Date.now();
  const restore = eq(restoreRuns.id, run.id);
  const idle = vaultIdleAt(now);
  const ready = sql`${sameUpload(run)} and ${EMPTY_LIBRARY} and ${idle}`;
  const starting = sql`exists (select 1 from ${restoreRuns} where ${ready})`;

  return guardedWrite(db, starting, openingRestoreJob(db, restore), [
    ...clearedAtStart(db, sql`true`),
    ...fencedVaultAfter(
      db,
      db
        .update(restoreRuns)
        .set({
          state: "running",
          generationFiles: true,
          ...entering("check"),
          updatedAt: now,
        })
        .where(restore),
    ),
  ]);
}

async function refusedWhileUploading(
  db: Database,
  id: number,
  refusal: StartedRestore,
): Promise<StartedRestore> {
  const run = await restoreById(db, id);

  if (run === null) return { kind: "missing" };

  return run.state === "uploading" ? refusal : { kind: "not-uploading" };
}

export async function startRestore(ports: JobPorts, id: number): Promise<StartedRestore> {
  const { db } = ports;
  const run = await restoreById(db, id);

  if (run === null) return { kind: "missing" };

  if (startedByOlderVersion(run)) return { kind: "older-version" };
  if (run.state !== "uploading") return { kind: "not-uploading" };

  if (!(await libraryIsEmpty(db))) {
    return refusedWhileUploading(db, id, { kind: "library-not-empty" });
  }

  if (!(await holdsEveryPart(ports.files, run))) {
    return refusedWhileUploading(db, id, { kind: "incomplete-upload" });
  }

  if (await endedOverEntryLimit(ports, run)) return { kind: "too-many-entries" };

  const result = await opened(db, run);

  if (result === null) {
    const current = await restoreById(db, id);

    if (current === null) return { kind: "missing" };
    if (current.state !== "uploading") return { kind: "not-uploading" };
    if (current.partManifest !== run.partManifest) return { kind: "incomplete-upload" };
    if (!(await libraryIsEmpty(db))) return { kind: "library-not-empty" };

    return { kind: "vault-busy" };
  }

  await enqueueRows(ports, result);

  return { kind: "started" };
}

async function resumeRefusal(ports: JobPorts, id: number): Promise<ResumedRestore | null> {
  const run = await restoreById(ports.db, id);

  if (run === null) return { kind: "missing" };

  if (!(await isNewestRestore(ports.db, id))) return { kind: "superseded" };

  if (startedByOlderVersion(run)) return { kind: "older-version" };

  if (run.state !== "paused") return { kind: "not-resumable" };

  if (!(await keepsEveryPart(ports, run))) return { kind: "incomplete-upload" };

  return null;
}

export async function resumeRestore(ports: JobPorts, id: number): Promise<ResumedRestore> {
  const { db } = ports;
  const refused = await resumeRefusal(ports, id);

  if (refused !== null) return refused;

  const waiting = sql`${restoreRuns.id} = ${id} and ${KEPT_FOR_RESUME}`;

  const written = await guardedWrite(
    db,
    sql`exists (select 1 from ${restoreRuns} where ${waiting})`,
    openingRestoreJob(db, waiting),
    [db.update(restoreRuns).set({ state: "running", updatedAt: Date.now() }).where(waiting)],
  );

  if (written === null) return (await resumeRefusal(ports, id)) ?? { kind: "not-resumable" };

  await enqueueRows(ports, written);

  return { kind: "resumed" };
}
