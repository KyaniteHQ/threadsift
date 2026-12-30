import { WaitingLinksSchema } from "../../../src/core/contract/waiting-contract.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { callOk, del, parsedFrom } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

export const WAITING_LINKS_PATH = "/api/waiting-links";

export async function fetchWaitingLinks(signal: AbortSignal): Promise<ReadonlyArray<WaitingLink>> {
  return (await parsedFrom("GET", WAITING_LINKS_PATH, WaitingLinksSchema, { signal })).links;
}

export async function deleteWaitingLink(url: string, database: string): Promise<void> {
  await callOk(
    del(DATABASE_WRITE_DEADLINE),
    `${WAITING_LINKS_PATH}?url=${encodeURIComponent(url)}`,
    { database },
  );
}
