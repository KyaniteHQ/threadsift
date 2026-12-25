import { and, eq, sql } from "drizzle-orm";

import { restorePartKey } from "../../../core/contract/file-keys.ts";
import { RESTORE_PART_BYTES } from "../../../core/contract/limits.ts";
import { partLength, partsOf } from "../../../core/contract/restore-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { guardsCleared, refusedBy } from "../../../core/kernel/guards.ts";
import { restoreGuard, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { restoreRuns } from "../../../core/schema/schema.ts";
import { selectedParts } from "./restore-manifest.ts";
import { libraryIsEmpty, restoreById, startedByOlderVersion } from "./restore-state.ts";

const ONE_OPEN_RESTORE = /UNIQUE constraint failed: (?:index 'restores_one_open'|restores\.)/u;

type NewRestore =
  | { readonly kind: "created"; readonly id: number; readonly partBytes: number }
  | { readonly kind: "wrong-parts" }
  | { readonly kind: "library-not-empty" }
  | { readonly kind: "restore-open" };

export async function createRestore(
  db: Database,
  { bytes, parts }: Readonly<{ bytes: number; parts: number }>,
): Promise<NewRestore> {
  if (parts !== partsOf(bytes)) return { kind: "wrong-parts" };

  if (!(await libraryIsEmpty(db))) return { kind: "library-not-empty" };

  const now = Date.now();

  try {
    const created = await whileOpen(async () => {
      const [, [row]] = await db.batch([
        restoreGuard(db),
        db
          .insert(restoreRuns)
          .values({
            state: "uploading",
            partManifest: "{}",
            bytes,
            parts,
            partBytes: RESTORE_PART_BYTES,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: restoreRuns.id }),
        guardsCleared(db),
      ]);

      if (row === undefined) throw new Error("The restore insert returned no row");

      return row;
    });

    if ("kind" in created) return { kind: "restore-open" };

    return { kind: "created", id: created.id, partBytes: RESTORE_PART_BYTES };
  } catch (error) {
    if (refusedBy(error, ONE_OPEN_RESTORE)) return { kind: "restore-open" };

    throw error;
  }
}

type StoredPart =
  | { readonly kind: "stored" }
  | { readonly kind: "missing" }
  | { readonly kind: "older-version" }
  | { readonly kind: "not-uploading" }
  | { readonly kind: "wrong-length" };

function selectPart(
  db: Database,
  run: Readonly<{ id: number; createdAt: number }>,
  part: number,
  version: string,
) {
  const { id } = run;
  return db
    .update(restoreRuns)
    .set({
      updatedAt: Date.now(),
      partManifest: sql`json_set(${restoreRuns.partManifest}, ${'$."' + String(part) + '"'}, ${version})`,
    })
    .where(
      and(
        eq(restoreRuns.id, id),
        eq(restoreRuns.createdAt, run.createdAt),
        eq(restoreRuns.state, "uploading"),
        sql`${restoreRuns.partManifest} is not null`,
      ),
    )
    .returning({ id: restoreRuns.id });
}

export async function storePart(
  { db, files }: Pick<JobPorts, "db" | "files">,
  { id, part, bytes }: Readonly<{ id: number; part: number; bytes: Uint8Array }>,
): Promise<StoredPart> {
  const run = await restoreById(db, id);

  if (run === null || part > run.parts) return { kind: "missing" };

  if (startedByOlderVersion(run)) return { kind: "older-version" };
  if (run.state !== "uploading") return { kind: "not-uploading" };

  if (bytes.length !== partLength(run, part)) return { kind: "wrong-length" };

  const version = crypto.randomUUID().replaceAll("-", "");
  const previous = selectedParts(run).get(part);
  const key = restorePartKey(id, part, version);

  await files.put(key, bytes);

  const touched = await selectPart(db, run, part, version);

  const obsolete = touched.length === 0 ? key : previous;

  if (obsolete !== undefined) {
    await bestEffort({ event: "restore-upload-part-not-removed", fields: { restoreId: id } }, () =>
      files.delete([obsolete]),
    );
  }

  return touched.length === 0 ? { kind: "not-uploading" } : { kind: "stored" };
}
