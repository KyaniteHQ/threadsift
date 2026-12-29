import { and, eq, or } from "drizzle-orm";

import { RESTORE_FILES_ROOT, finalKeyOf, ownerIdOf } from "../../../core/contract/file-keys.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import { among, inArray } from "../../../core/kernel/sql-expressions.ts";
import { restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { deleteMatching } from "../../../core/stored-files/file-pages.ts";
import { abandonedUploadsCancelled, unresumablePartsReleased } from "./restore-lifecycle.ts";
import { selectedParts } from "./restore-manifest.ts";

export async function removeParts(files: FileStore, run: Readonly<RestoreRow>) {
  await files.delete(Array.from(selectedParts(run).values()));
}

type PartPorts = Pick<JobPorts, "db" | "files">;

async function holdingParts(
  db: Database,
  keys: ReadonlyArray<string>,
): Promise<ReadonlyMap<number, ReadonlySet<string> | null>> {
  const owners = [
    ...new Set(
      keys.flatMap((key) => {
        const id = ownerIdOf(key, "restores");

        return id === null ? [] : [id];
      }),
    ),
  ];

  const holding = await db
    .select()
    .from(restoreRuns)
    .where(
      and(
        among(restoreRuns.id, owners),
        or(
          inArray(restoreRuns.state, ["uploading", "running"]),
          and(eq(restoreRuns.state, "paused"), eq(restoreRuns.partsReleased, false)),
        ),
      ),
    );

  return new Map(
    holding.map((run) => [
      run.id,
      run.state === "uploading" ? null : new Set(selectedParts(run).values()),
    ]),
  );
}

async function strayParts(
  db: Database,
  keys: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  const holding = await holdingParts(db, keys);

  return keys.filter((key) => {
    const id = ownerIdOf(key, "restores");

    const kept = id === null ? undefined : holding.get(id);

    return kept === undefined || (kept !== null && finalKeyOf(key) === key && !kept.has(key));
  });
}

export async function cleanRestoreParts(ports: Readonly<PartPorts>): Promise<void> {
  await ports.db.batch([abandonedUploadsCancelled(ports.db), unresumablePartsReleased(ports.db)]);

  const removed = await deleteMatching(ports.files, RESTORE_FILES_ROOT, (keys) =>
    strayParts(ports.db, keys),
  );

  if (removed > 0) report("restore-stray-parts-removed", { keys: removed });
}
