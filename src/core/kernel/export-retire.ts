import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { exportFilesPrefix } from "../contract/file-keys.ts";
import type { Database } from "./database.ts";
import { removeUnder } from "./file-pages.ts";
import type { FileStore } from "./file-store.ts";
import { closeMatchingJobs } from "./job-close.ts";
import { exportRuns, jobs } from "./schema.ts";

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
  const [first, ...rest] = retired;

  if (first === undefined) return;

  await removeUnder(files, exportFilesPrefix(first.id), beforeDelete);
  await removedExportObjects(files, rest, beforeDelete);
}
