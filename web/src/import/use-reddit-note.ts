import { redditRefOf } from "../../../src/core/contract/links.ts";
import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import { useRead } from "../base/use-read.ts";
import { fetchRedditAccount } from "../data/reddit-account-api.ts";

export function redditLinkCount(links: ReadonlyArray<string>): number {
  return links.filter((link) => redditRefOf(link) !== null).length;
}

export function useRedditNote(): RedditAccountView | null {
  return useRead<RedditAccountView | null>(fetchRedditAccount, null, null);
}
