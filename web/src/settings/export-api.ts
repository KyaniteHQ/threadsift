import { ExportStatusSchema } from "../../../src/core/contract/export-contract.ts";
import { callOk, del, parsedFrom, post } from "../base/calls.ts";
import { callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

const ENDPOINT = "/api/export";

export function exportDownloadAddress(id: number): string {
  return `${ENDPOINT}/${String(id)}/download`;
}

export function fetchExportStatus(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, ExportStatusSchema, { signal });
}

export async function startExport(): Promise<"requested" | "restoring"> {
  const answer = await callUnlessRestoring(post(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, {
    tolerates: [409],
  });

  return isRestoring(answer) ? "restoring" : "requested";
}

export async function deleteExport(id: number): Promise<void> {
  await callOk(del(DATABASE_WRITE_DEADLINE_MS), `${ENDPOINT}?id=${String(id)}`, {
    tolerates: [404],
  });
}
