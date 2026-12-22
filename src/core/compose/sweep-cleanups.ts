import { cleanExports } from "../../features/export/core/export-cleanup.ts";
import { indexInBackground } from "../../features/item/core/search-index.ts";
import { cleanRestoreParts } from "../../features/restore/core/restore-parts.ts";
import type { JobPorts } from "../kernel/job-outcome.ts";
import { cleanFiles } from "./file-cleanup.ts";
import { cleanSentTexts } from "./sent-text-cleanup.ts";

export type Stage = readonly [name: string, run: () => Promise<void>];

export async function cleanupInDemo(ports: JobPorts): Promise<void> {
  await Promise.all([
    cleanFiles(ports),
    cleanSentTexts(ports.db, Date.now()),
    indexInBackground(ports.db),
  ]);
}

export function cleanupStages(ports: JobPorts): ReadonlyArray<Stage> {
  return [
    ["exports", () => cleanExports(ports)],
    ["restores", () => cleanRestoreParts(ports)],
    ["files", () => cleanFiles(ports)],
    ["sent-texts", () => cleanSentTexts(ports.db, Date.now())],
    ["search", () => indexInBackground(ports.db)],
  ];
}
