import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { exportFilesPrefix } from "../../../core/contract/file-keys.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import { exportRuns, jobs } from "../../../core/schema/schema.ts";
import { removeUnder } from "../../../core/stored-files/file-pages.ts";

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
