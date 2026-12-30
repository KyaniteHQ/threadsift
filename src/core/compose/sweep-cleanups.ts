import { cleanExports } from "../../features/backup/core/export-cleanup.ts";
import { cleanRestoreParts } from "../../features/backup/core/restore-parts.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { cleanFiles } from "./file-cleanup.ts";

export type Stage = readonly [name: string, run: () => Promise<void>];

export function cleanupStages(ports: JobPorts): ReadonlyArray<Stage> {
  return [
    ["exports", () => cleanExports(ports)],
    ["restores", () => cleanRestoreParts(ports)],
    ["files", () => cleanFiles(ports)],
  ];
}
