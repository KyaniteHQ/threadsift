import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { deletedTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { tidyingsCleared } from "../../../core/digest-state/tidying-rows.ts";
import { copiesNoLongerCurrent, endedExport } from "../../../core/export-runs/export-state.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import { restoreChanges } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { backupTable } from "./backup-tables.ts";
import { startRefused } from "./restore-lifecycle.ts";
import { removeParts } from "./restore-parts.ts";
import { RESTORE_ORDER, tableSpec } from "./restore-registry.ts";
import { listsTooManyEntries, partSource } from "./restore-source.ts";

const LEFTOVER_TABLES = RESTORE_ORDER.flatMap((name) => {
  const table = tableSpec(name)?.table;

  return table !== undefined && backupTable(name).clearedAtStart === true ? [table] : [];
});

export function clearedAtStart(db: Database, starting: Readonly<SQLWrapper>) {
  return [
    deletedTasks(db, starting),
    endedExport(db, starting, "cancelled"),
    copiesNoLongerCurrent(db, starting),
    tidyingsCleared(db, starting),
    db.delete(restoreChanges).where(sql`${starting}`),
    ...LEFTOVER_TABLES.map((table) => db.delete(table).where(sql`${starting}`)),
  ] as const;
}

export async function endedOverEntryLimit(
  { db, files, config }: Pick<JobPorts, "db" | "files" | "config">,
  run: Readonly<RestoreRow>,
): Promise<boolean> {
  if (!(await listsTooManyEntries(partSource(files, run), config.restoreEntryLimit))) return false;

  const ended = await startRefused(db, run, "too-many-entries");

  if (ended.length === 0) return false;

  report("restore-start-refused", { restoreId: run.id, failure: "too-many-entries" });
  await bestEffort(
    { event: "restore-start-parts-not-removed", fields: { restoreId: run.id } },
    () => removeParts(files, run),
  );

  return true;
}
