import { removeOldExports } from "../../../core/export-runs/export-removal.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { clearedLibraryChanges } from "./library-changes.ts";

export async function cleanExports(ports: Readonly<Pick<JobPorts, "db" | "files">>): Promise<void> {
  await removeOldExports(ports);
  await clearedLibraryChanges(ports.db);
}
