import type { DismissNotice } from "../../../src/core/contract/notice-contract.ts";
import {
  WaitingLinksSchema,
  WaitingPageSchema,
} from "../../../src/core/contract/waiting-contract.ts";
import type {
  WaitingLink,
  WaitingLinks,
  WaitingPage,
} from "../../../src/core/contract/waiting-contract.ts";
import { callOk, del, parsedFrom, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

const WAITING_LINKS_PATH = "/api/waiting-links";

export type PressedLink = Readonly<Pick<WaitingLink, "url" | "claim">>;

export function fetchWaitingLinks(signal: AbortSignal): Promise<WaitingLinks> {
  return parsedFrom("GET", WAITING_LINKS_PATH, WaitingLinksSchema, { signal });
}

export function fetchWaitingLinksAfter(cursor: string, signal: AbortSignal): Promise<WaitingPage> {
  return parsedFrom("GET", `${WAITING_LINKS_PATH}?cursor=${cursor}`, WaitingPageSchema, { signal });
}

export async function fetchEveryLinkAfter(
  cursor: string | null,
  signal: AbortSignal,
): Promise<ReadonlyArray<WaitingLink>> {
  if (cursor === null) return [];

  const { links, next } = await fetchWaitingLinksAfter(cursor, signal);

  return [...links, ...(await fetchEveryLinkAfter(next, signal))];
}

export async function deleteWaitingLink(
  { url, claim }: PressedLink,
  database: string,
): Promise<"removed" | "changed"> {
  const { status } = await callOk(del(DATABASE_WRITE_DEADLINE), WAITING_LINKS_PATH, {
    database,
    json: { url, claim },
    keepalive: true,
    tolerates: [409],
  });

  return status === 409 ? "changed" : "removed";
}

export async function dismissNotice({ notice, at }: DismissNotice): Promise<void> {
  await callOk(post(DATABASE_WRITE_DEADLINE), "/api/library-notices/dismiss", {
    json: { notice, at },
  });
}
