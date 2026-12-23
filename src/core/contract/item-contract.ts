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

export const REDDIT_KINDS = ["reddit-post", "reddit-comment"] as const;

export const THREAD_SOURCES = ["reddit", "x"] as const satisfies ReadonlyArray<Source>;

export const ITEM_SORTS = ["saved-newest", "saved-oldest", "posted-newest"] as const;

export const DEFAULT_SORT: ItemSort = "saved-newest";

export const READING_STATES = ["unread", "started", "read"] as const;

export type ReadingState = (typeof READING_STATES)[number];

export const ITEM_VIEWS = ["to-read", "started", "all"] as const;

export type ItemView = (typeof ITEM_VIEWS)[number];

export const DEFAULT_VIEW: ItemView = "all";

export const VIEW_STATES: Readonly<Record<ItemView, ReadonlyArray<ReadingState>>> = {
  "to-read": ["unread", "started"],
  started: ["started"],
  all: READING_STATES,
};

export function readingStateOf({
  readToEnd,
  readingProgress,
}: Readonly<{ readToEnd: boolean; readingProgress: number | null }>): ReadingState {
  if (readToEnd) return "read";

  return readingProgress === null ? "unread" : "started";
}

export function fitsView(view: ItemView, item: Parameters<typeof readingStateOf>[0]): boolean {
  return VIEW_STATES[view].includes(readingStateOf(item));
}

export const SEARCH_MAX = 200;

const ITEM_STATUSES = ["processing", "ready", "failed"] as const;

export const FAILURE_REASONS = ["timeout", "network", "gave-up", "rate-limited"] as const;

export const DIGEST_OUTCOMES = ["none", "pending", "failed"] as const;

export type Source = (typeof SOURCES)[number];

export type ThreadSource = (typeof THREAD_SOURCES)[number];

export function isThreadSource(source: Source): source is ThreadSource {
  return THREAD_SOURCES.some((threadSource) => threadSource === source);
}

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
