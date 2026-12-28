import { cleanExports } from "../../features/backup/core/export-cleanup.ts";
import { cleanRestoreParts } from "../../features/backup/core/restore-parts.ts";
import { indexInBackground } from "../../features/item/core/search-index.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { cleanFiles } from "./file-cleanup.ts";

export type Stage = readonly [name: string, run: () => Promise<void>];

export async function cleanupInDemo(ports: JobPorts): Promise<void> {
  await Promise.all([cleanFiles(ports), indexInBackground(ports.db)]);
}

export function cleanupStages(ports: JobPorts): ReadonlyArray<Stage> {
  return [
    ["exports", () => cleanExports(ports)],
    ["restores", () => cleanRestoreParts(ports)],
    ["files", () => cleanFiles(ports)],
    ["search", () => indexInBackground(ports.db)],
  ];
}
