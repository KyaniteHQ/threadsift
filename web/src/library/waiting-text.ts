import { isGitHubLink } from "../../../src/core/contract/links.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";
import { LAST_TRIED, MAYBE_PRIVATE } from "../base/text.ts";
import { whenOf } from "../base/wait-text.ts";

export const WAITING_LINKS = {
  heading: "Waiting links",
  retryAll: "Try all again",
  fix: "Fix address",
  remove: "Remove",
  address: "New address",
  addressMissing: "Enter the new address.",
  removing: "Removing",
  save: "Save",
  cancel: "Cancel",
  unread: "Couldn’t load the waiting links.",
  loadingAll: "Loading all links…",
  noneTried: "Couldn’t load all waiting links, so none was tried again.",
  fold: "Hide links",
  foldMore: "Show fewer links",
} as const;

const SHOW_ALL = "Show {count} links";
const SHOW_ONE = "Show {count} more link";
const SHOW_MANY = "Show {count} more links";

const REASONS = {
  unopened: "Not opened yet.",
  unreached: "Couldn’t reach the website.",
  "no-host": "No website has this address.",
  "not-found": "There is no page at this address.",
  refused: "This link leads to an address that isn’t reachable from the public internet.",
} as const satisfies Readonly<Record<WaitingLink["state"], string>>;

const AGAIN = "Threadsift will try again {when}.";
const AGAIN_DUE = "Threadsift will try again.";

export function unfoldLabel(shown: number, links: number): string {
  return shown === 0
    ? filled(SHOW_ALL, { count: String(links) })
    : plural(links - shown, SHOW_ONE, SHOW_MANY);
}

function reasonOf({ url, state }: WaitingLink): string {
  return state === "not-found" && isGitHubLink(url)
    ? `${REASONS[state]} ${MAYBE_PRIVATE}`
    : REASONS[state];
}

function triesOf({ lastTriedAt, nextTryAt }: WaitingLink, now: number): string | null {
  if (nextTryAt !== null) {
    return nextTryAt <= now ? AGAIN_DUE : filled(AGAIN, { when: whenOf(nextTryAt, now) });
  }

  return lastTriedAt === null ? null : filled(LAST_TRIED, { when: whenOf(lastTriedAt, now) });
}

export function waitingLinkText(link: WaitingLink, now: number): string {
  return [reasonOf(link), triesOf(link, now)].filter(Boolean).join(" ");
}
