import { and, eq, or, sql } from "drizzle-orm";

import { EXPORT_CLEANUP_BATCH, EXPORT_KEEP_MS, SETTLE_MS } from "../contract/export-contract.ts";
import { EXPORT_FILES_ROOT, exportFilesPrefix, ownerIdOf } from "../contract/file-keys.ts";
import type { Database } from "../kernel/database.ts";
import { bestEffort, report } from "../kernel/failure-log.ts";
import type { Ports } from "../kernel/ports.ts";
import { among, keptLongEnough } from "../kernel/sql-expressions.ts";
import { restoreHoldsLibrary } from "../library-hold/restore-hold.ts";
import { exportRuns } from "../schema/schema.ts";
import { deleteMatching, removeUnder } from "../stored-files/file-pages.ts";
import {
  DAILY_COPY,
  OWN_EXPORT,
  endedExport,
  exportExpired,
  exportRemoving,
  retiredExportRuns,
} from "./export-state.ts";

type RemovalPorts = Readonly<Pick<Ports, "db" | "files">>;

export async function removeExport({ db, files }: RemovalPorts, id: number): Promise<void> {
  await exportRemoving(db, id);

  await removeUnder(files, exportFilesPrefix(id));

  await exportExpired(db, id);
}

export async function removeReplacedExport(ports: RemovalPorts, id: number): Promise<void> {
  await bestEffort({ event: "export-cleanup-failed", fields: { exportId: id } }, () =>
    removeExport(ports, id),
  );
}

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

export async function removeOldExports(ports: RemovalPorts): Promise<void> {
  const { db, files } = ports;
  const now = Date.now();

  await endedExport(
    db,
    sql`${DAILY_COPY} and ${exportRuns.state} = 'ready' and ${keptLongEnough(exportRuns.updatedAt, EXPORT_KEEP_MS, now)}`,
    "gave-up",
  );

  const stale = await db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(
      or(
        eq(exportRuns.state, "removing"),
        and(eq(exportRuns.state, "failed"), keptLongEnough(exportRuns.updatedAt, SETTLE_MS, now)),
        and(
          eq(exportRuns.state, "ready"),
          OWN_EXPORT,
          keptLongEnough(exportRuns.finishedAt, EXPORT_KEEP_MS, now),
        ),
      ),
    )
    .orderBy(exportRuns.id)
    .limit(EXPORT_CLEANUP_BATCH);

  await Promise.all(stale.map(({ id }) => removeExport(ports, id)));

  const removed = await deleteMatching(files, EXPORT_FILES_ROOT, (keys) => expiredKeys(db, keys));

  if (removed > 0) report("export-stray-objects-removed", { keys: removed });
}

class LibraryHeld extends Error {}

async function libraryOpen(db: Database): Promise<void> {
  if (await restoreHoldsLibrary(db)) throw new LibraryHeld("A Restore holds the library");
}

export async function removeRetiredExportFiles({ db, files }: RemovalPorts): Promise<void> {
  await bestEffort({ event: "retired-export-objects-not-deleted", fields: {} }, async () => {
    const retired = await retiredExportRuns(db);

    try {
      await Promise.all(
        retired.map(({ id }) => removeUnder(files, exportFilesPrefix(id), () => libraryOpen(db))),
      );
    } catch (error) {
      if (!(error instanceof LibraryHeld)) throw error;
    }
  });
}
