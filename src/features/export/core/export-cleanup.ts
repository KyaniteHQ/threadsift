import { and, eq, inArray, lt, or } from "drizzle-orm";

import {
  EXPORT_CLEANUP_BATCH,
  EXPORT_KEEP_MS,
  SETTLE_MS,
} from "../../../core/contract/export-contract.ts";
import {
  EXPORT_FILES_ROOT,
  exportFilesPrefix,
  ownerIdOf,
} from "../../../core/contract/file-keys.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { deleteMatching, removeUnder } from "../../../core/stored-files/file-pages.ts";
import { clearedLibraryChanges } from "../../archive/core/library-changes.ts";

type CleanupPorts = Pick<JobPorts, "db" | "files">;

async function expiredKeys(
  db: Database,
  keys: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  const owned = keys.flatMap((key) => {
    const id = ownerIdOf(key, "exports");

    return id === null ? [] : [{ key, id }];
  });

  const owners = [...new Set(owned.map(({ id }) => id))];

  const expired = await db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(and(eq(exportRuns.state, "expired"), among(exportRuns.id, owners)));

  const ids = new Set(expired.map(({ id }) => id));

  return owned.flatMap(({ key, id }) => (ids.has(id) ? [key] : []));
}

export async function removeExport({ db, files }: Readonly<CleanupPorts>, id: number) {
  await db
    .update(exportRuns)
    .set({ state: "removing", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), inArray(exportRuns.state, ["ready", "failed"])));

  await removeUnder(files, exportFilesPrefix(id));

  await db
    .update(exportRuns)
    .set({ state: "expired", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "removing")));
}

export async function removeQuietly(ports: Readonly<CleanupPorts>, id: number): Promise<void> {
  await bestEffort({ event: "export-cleanup-failed", fields: { exportId: id } }, () =>
    removeExport(ports, id),
  );
}

export async function cleanExports(ports: Readonly<CleanupPorts>): Promise<void> {
  const stale = await ports.db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(
      or(
        eq(exportRuns.state, "removing"),
        and(eq(exportRuns.state, "failed"), lt(exportRuns.updatedAt, Date.now() - SETTLE_MS)),
        and(eq(exportRuns.state, "ready"), lt(exportRuns.finishedAt, Date.now() - EXPORT_KEEP_MS)),
      ),
    )
    .orderBy(exportRuns.id)
    .limit(EXPORT_CLEANUP_BATCH);

  await Promise.all(stale.map(({ id }) => removeExport(ports, id)));
  await clearedLibraryChanges(ports.db);

  const removed = await deleteMatching(ports.files, EXPORT_FILES_ROOT, (keys) =>
    expiredKeys(ports.db, keys),
  );

  if (removed > 0) report("export-stray-objects-removed", { keys: removed });
}
