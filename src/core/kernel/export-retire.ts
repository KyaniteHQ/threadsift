import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { exportFilesPrefix } from "../contract/file-keys.ts";
import type { Database } from "./database.ts";
import { removeUnder } from "./file-pages.ts";
import { closeMatchingJobs } from "./job-close.ts";
import type { JobPorts } from "./job-outcome.ts";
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

export async function removedRetiredObjects(
  { db, files }: Readonly<Pick<JobPorts, "db" | "files">>,
  beforeDelete?: () => Promise<void>,
): Promise<void> {
  const retired = await db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(and(eq(exportRuns.state, "failed"), eq(exportRuns.failure, "x-post-removed")));

  await Promise.all(
    retired.map(({ id }) => removeUnder(files, exportFilesPrefix(id), beforeDelete)),
  );
}
