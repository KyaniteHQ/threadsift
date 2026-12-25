import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { deletedUndigestedTasks } from "../../../core/ai-tasks/ai-task-rows.ts";
import { endedExport } from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import { restoreChanges, restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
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
  if (!(await listsTooManyEntries(partSource(files, run), config.restoreEntryLimit))) return false;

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
