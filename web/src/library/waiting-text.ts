import { isGitHubLink } from "../../../src/core/contract/links.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { filled } from "../base/filled.ts";
import { joinedText } from "../base/joined-text.ts";
import { plural } from "../base/plural.ts";
import { LAST_TRIED, MAYBE_PRIVATE } from "../base/text.ts";
import { whenOf } from "../base/wait-text.ts";

export const WAITING_LINKS = {
  show: "Show",
  hide: "Hide",
  retryAll: "Try all again",
  fix: "Fix address",
  remove: "Remove",
  removing: "Removing…",
  asksRemove: "Remove this link? Threadsift won’t save it.",
  address: "New address",
  save: "Save",
  cancel: "Cancel",
  unread: "Couldn’t load the waiting links.",
  notRemoved: "Couldn’t remove this link. Try again.",
} as const;

const REASONS = {
  unopened: "Not opened yet.",
  unreached: "Couldn’t reach the website.",
  "no-host": "No website has this address.",
  "not-found": "There is no page at this address.",
  refused: "This link leads to an address that isn’t reachable from the public internet.",
} as const satisfies Readonly<Record<WaitingLink["state"], string>>;

const AGAIN = "Threadsift will try again {when}.";
const AGAIN_DUE = "Threadsift will try again.";

const ONE_WAITS = "1 link isn’t saved";
const MANY_WAIT = "{count} links aren’t saved";

export const headingOf = (count: number): string => plural(count, ONE_WAITS, MANY_WAIT);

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

export function waitingLinkText(link: WaitingLink, now: number): string | null {
  return joinedText([reasonOf(link), triesOf(link, now)], " ");
}
