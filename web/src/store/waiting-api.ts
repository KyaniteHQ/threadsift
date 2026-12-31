import { WaitingLinksSchema } from "../../../src/core/contract/waiting-contract.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { callOk, del, parsedFrom } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

export const WAITING_LINKS_PATH = "/api/waiting-links";

export function fetchWaitingLinks(signal: AbortSignal): Promise<WaitingLinks> {
  return parsedFrom("GET", WAITING_LINKS_PATH, WaitingLinksSchema, { signal });
}

export async function deleteWaitingLink(url: string, database: string): Promise<void> {
  await callOk(del(DATABASE_WRITE_DEADLINE), WAITING_LINKS_PATH, { database, json: { url } });
}
