import { redditRefOf } from "../../src/core/contract/links.ts";
import type { RedditAccountView } from "../../src/core/contract/reddit-account-contract.ts";
import { fetchRedditAccount } from "./reddit-account-api.ts";
import { useRead } from "./use-read.ts";

function isRedditLink(link: string): boolean {
  try {
    return redditRefOf(link) !== null;
  } catch {
    return false;
  }
}

export function redditLinkCount(links: ReadonlyArray<string>): number {
  return links.filter((link) => isRedditLink(link)).length;
}

export function useRedditNote(): RedditAccountView | null {
  return useRead<RedditAccountView | null>(fetchRedditAccount, null, null);
}
