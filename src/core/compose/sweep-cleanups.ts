import { cleanExports } from "../../features/backup/core/export-cleanup.ts";
import { cleanRestoreParts } from "../../features/backup/core/restore-parts.ts";
import { fillSearch } from "../../features/item/core/search-fill.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { cleanFiles } from "./file-cleanup.ts";

export type Stage = readonly [name: string, run: () => Promise<void>];

export async function cleanupInDemo(ports: JobPorts): Promise<void> {
  await Promise.all([cleanFiles(ports), fillSearch(ports)]);
}

export function cleanupStages(ports: JobPorts): ReadonlyArray<Stage> {
  return [
    ["exports", () => cleanExports(ports)],
    ["restores", () => cleanRestoreParts(ports)],
    ["files", () => cleanFiles(ports)],
    ["search", () => fillSearch(ports)],
  ];
}
