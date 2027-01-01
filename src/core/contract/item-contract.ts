import { GIVEN_UP_READS } from "./fetch-results.ts";
export const SOURCES = ["reddit", "x", "github", "article", "other"] as const;

export const ARTICLE_KIND = "article";

export const KINDS = [
  "reddit-post",
  "reddit-comment",
  "x-post",
  "github-repo",
  ARTICLE_KIND,
  "link",
] as const;

export const THREAD_SOURCES = ["x"] as const satisfies ReadonlyArray<Source>;

export type ThreadSource = (typeof THREAD_SOURCES)[number];

export const COMMENT_KINDS = ["comment", "more"] as const;

export const ITEM_SORTS = ["saved-newest", "saved-oldest", "posted-newest"] as const;

export const DEFAULT_SORT: ItemSort = "saved-newest";

export const ITEM_VIEWS = ["all", "to-read"] as const;

export type ItemView = (typeof ITEM_VIEWS)[number];

export const DEFAULT_VIEW: ItemView = "all";

export const SEARCH_MAX = 200;

const ITEM_STATUSES = ["processing", "ready", "failed"] as const;

export const FAILURE_REASONS = ["timeout", "network", ...GIVEN_UP_READS] as const;

export const DIGEST_OUTCOMES = ["none", "pending", "failed"] as const;

export type Source = (typeof SOURCES)[number];

export type Kind = (typeof KINDS)[number];

export type ItemSort = (typeof ITEM_SORTS)[number];

export type ItemStatus = (typeof ITEM_STATUSES)[number];

export type FailureReason = (typeof FAILURE_REASONS)[number];

export type DigestOutcome = (typeof DIGEST_OUTCOMES)[number];

export const SOURCE_OF_KIND: Readonly<Record<Kind, Source>> = {
  "reddit-post": "reddit",
  "reddit-comment": "reddit",
  "x-post": "x",
  "github-repo": "github",
  [ARTICLE_KIND]: "article",
  link: "other",
};
