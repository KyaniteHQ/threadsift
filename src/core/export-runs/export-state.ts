import { and, eq, inArray, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { NO_TALLY } from "../contract/export-contract.ts";
import type { ExportFailure } from "../contract/export-contract.ts";
import { exportFilesPrefix } from "../contract/file-keys.ts";
import { closeMatchingJobs } from "../jobs/job-close.ts";
import type { Database } from "../kernel/database.ts";
import type { FileStore } from "../kernel/file-store.ts";
import { exportRuns, jobs, libraryChanges } from "../schema/schema.ts";
import { removeUnder } from "../stored-files/file-pages.ts";

export function retiredExports(db: Database, now: number): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db
      .update(exportRuns)
      .set({ state: "failed", failure: "x-post-removed", updatedAt: now })
      .where(inArray(exportRuns.state, ["ready", "running"])),
    ...closeMatchingJobs(db, eq(jobs.kind, "export")),
  ];
}

export function retiredExportRuns(db: Database) {
  return db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(and(eq(exportRuns.state, "failed"), eq(exportRuns.failure, "x-post-removed")));
}

export async function removedExportObjects(
  files: Pick<FileStore, "list" | "delete">,
  retired: ReadonlyArray<Readonly<{ id: number }>>,
  beforeDelete: () => Promise<void>,
): Promise<void> {
  await Promise.all(
    retired.map(({ id }) => removeUnder(files, exportFilesPrefix(id), beforeDelete)),
  );
}

export function openedExport(db: Database, now: number) {
  return [
    db
      .update(exportRuns)
      .set({ state: "failed", failure: "replaced", updatedAt: now })
      .where(eq(exportRuns.state, "ready"))
      .returning({ id: exportRuns.id }),
    db
      .insert(exportRuns)
      .values({
        state: "running",
        createdAt: now,
        updatedAt: now,
        tally: JSON.stringify(NO_TALLY),
        changesFrom: sql`(select coalesce(max(${libraryChanges.seq}), 0) from ${libraryChanges})`,
      })
      .returning({ id: exportRuns.id }),
  ] as const;
}

type Progress = Pick<
  typeof exportRuns.$inferInsert,
  "stream" | "cursor" | "entries" | "dataBytes" | "dirBytes" | "parts" | "tally"
>;

export function exportAdvanced(
  db: Database,
  id: number,
  progress: Readonly<Progress>,
  tailBytes: number | null,
) {
  const now = Date.now();
  const advanced = { ...progress, updatedAt: now };

  return db
    .update(exportRuns)
    .set(
      tailBytes === null ? advanced : { ...advanced, state: "ready", finishedAt: now, tailBytes },
    )
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "running")));
}

export function endedExport(db: Database, which: Readonly<SQLWrapper>, reason: ExportFailure) {
  return db
    .update(exportRuns)
    .set({ state: "failed", failure: reason, updatedAt: Date.now() })
    .where(and(sql`${which}`, eq(exportRuns.state, "running")));
}

export function exportRemoving(db: Database, id: number) {
  return db
    .update(exportRuns)
    .set({ state: "removing", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), inArray(exportRuns.state, ["ready", "failed"])));
}

export function exportExpired(db: Database, id: number) {
  return db
    .update(exportRuns)
    .set({ state: "expired", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "removing")));
}
