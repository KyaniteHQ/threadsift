import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { deletedUndigestedTasks } from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { restoreChanges, restoreRuns } from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { endedExport } from "../../export/core/export-job.ts";
import { sameUpload } from "./restore-manifest.ts";
import { removeParts } from "./restore-parts.ts";
import { listsTooManyEntries, partSource } from "./restore-source.ts";

export function clearedAtStart(db: Database, starting: Readonly<SQLWrapper>) {
  return [
    deletedUndigestedTasks(db, starting),
    endedExport(db, starting, "cancelled"),
    db.delete(restoreChanges).where(sql`${starting}`),
  ] as const;
}

export async function endedOverEntryLimit(
  { db, files, config }: Pick<JobPorts, "db" | "files" | "config">,
  run: Readonly<RestoreRow>,
): Promise<boolean> {
  if (!(await listsTooManyEntries(partSource(files, run), config.installTarget))) return false;

  const ended = await db
    .update(restoreRuns)
    .set({
      state: "failed",
      failure: "too-many-entries",
      partsReleased: true,
      updatedAt: Date.now(),
    })
    .where(sameUpload(run))
    .returning({ id: restoreRuns.id });

  if (ended.length === 0) return false;

  report("restore-start-refused", { restoreId: run.id, failure: "too-many-entries" });
  await bestEffort(
    { event: "restore-start-parts-not-removed", fields: { restoreId: run.id } },
    () => removeParts(files, run),
  );

  return true;
}
