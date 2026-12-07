import type { FetchFailure } from "../../src/core/contract/fetch-results.ts";
import type { FailureReason, ReadState, Source } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { WaitReason } from "../../src/core/contract/job-contract.ts";
import type { XReadNote } from "../../src/core/contract/x-read-note.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";
import { type XNoticeKey, X_NOTICES } from "./x-text.ts";

export const PASTE_LABEL = "Link to add";
export const PASTE_PLACEHOLDER = "Paste a link";
export const ADD_LABEL = "Add";
export const SAVING_LABEL = "Saving…";
export const SAVING_STATUS = "Saving the link and reading the page title…";

export type NoteKey = Exclude<FetchFailure, "timeout" | "network">;

export type NoticeKey =
  | NoteKey
  | "empty"
  | "invalid"
  | "failed"
  | "restoring"
  | "title-kept"
  | XNoticeKey
  | "private";

export const INPUT_ERRORS: ReadonlySet<NoticeKey> = new Set(["empty", "invalid", "private"]);

export const NOTICES: Readonly<Record<NoticeKey, string>> = {
  empty: "Paste a link first.",
  invalid: "Links must start with https:// or http://.",
  failed: "Couldn’t save this link.",
  restoring: "Couldn’t save during a restore",
  refused:
    "Saved without a title. This link leads to an address that isn’t reachable from the public internet.",
  unsupported: "Saved without a title. This link redirected to an address that isn’t a web page.",
  "redirect-limit": "Saved without a title. This link redirected too many times.",
  "redirect-stopped":
    "Saved without a title. This link redirected to Reddit or X, which Threadsift doesn’t follow from another website.",
  unresolved:
    "Saved as pasted, without a title. Couldn’t find the post or comment this link points to.",
  status: "Saved without a title. The website answered with an error.",
  "no-title": "Saved without a title because the page has none.",
  unreadable: "Saved without a title. Couldn’t read the website’s answer.",
  "github-token":
    "Couldn’t update this item because GitHub rejected the saved token. Replace or remove the token in Settings, then paste the link again.",
  ...X_NOTICES,
  "title-kept": "Couldn’t read a new title. The saved one was kept.",
  private: "Can’t save this link",
};

const RESTORING_DETAILS = {
  paste:
    "Nothing was saved. Press Add again once the restore has finished or been cancelled in Backup in Settings.",
  retry:
    "Nothing was saved. Press Try again once the restore has finished or been cancelled in Backup in Settings.",
} as const;

export type Press = keyof typeof RESTORING_DETAILS;

export function noticeDetail(key: NoticeKey, press: Press): string | null {
  return key === "restoring" ? RESTORING_DETAILS[press] : (NOTICE_DETAILS[key] ?? null);
}

export function noticeLine(key: NoticeKey, press: Press): string {
  const detail = noticeDetail(key, press);

  return detail === null ? NOTICES[key] : `${NOTICES[key]}. ${detail}`;
}

export const NOTICE_DETAILS: Readonly<Partial<Record<NoticeKey, string>>> = {
  private: "Its address can’t be reached from the public internet, so the instance won’t fetch it.",
};

export const TOKEN_REFUSED = {
  message: "Couldn’t update this item because GitHub rejected the saved token.",
  link: "Open Settings",
} as const;

export const DISMISS_LABEL = "Dismiss";
export const RETRY_LABEL = "Try again";

export const CARD_TITLES = {
  reading: "Reading the link…",
  digesting: "Making the digest…",
  digested: "Added with digest",
  added: "Added",
  refreshed: "Refreshed",
  unchanged: "Already saved",
} as const;

const FAILURE_TITLES: Readonly<Record<FailureReason, string>> = {
  timeout: "The website didn’t answer in time",
  network: "Couldn’t reach the website",
  "gave-up": "Couldn’t read the link",
  "rate-limited": "Couldn’t update this item because GitHub kept limiting requests",
};

export function failureTitleOf({
  reason,
  xNote,
}: Readonly<{ reason: FailureReason; xNote: XReadNote | null }>): string {
  return xNote === null ? FAILURE_TITLES[reason] : NOTICES[xNote];
}

export const WAITING = {
  "github-rate-limit": {
    title: "Waiting for GitHub…",
    until: "GitHub is limiting requests. Threadsift will try again {when}.",
    due: "GitHub is limiting requests. Threadsift will try again.",
  },
  "grok-bot": {
    title: "Waiting for Grok Bot…",
    until: "Grok Bot is reading this item. Threadsift will check again {when}.",
    due: "Grok Bot is reading this item. Threadsift will check again.",
  },
  "reddit-limit": {
    title: "Waiting for Reddit…",
    until:
      "Threadsift reads one Reddit thread at a time within Reddit’s request limit and will check this one again {when}.",
    due: "Threadsift reads one Reddit thread at a time within Reddit’s request limit and will check this one again.",
  },
  "x-verify": {
    title: "Waiting for X…",
    until: "X isn’t answering or is limiting requests. Threadsift will try again {when}.",
    due: "X isn’t answering or is limiting requests. Threadsift will try again.",
  },
  "x-reread": {
    title: "Waiting for the grok CLI…",
    until: "The grok CLI couldn’t read this X post. Threadsift will try again {when}.",
    due: "The grok CLI couldn’t read this X post. Threadsift will try again.",
  },
  "x-api-budget": {
    title: "Waiting for the next UTC day…",
    until:
      "The amount left under today’s X API spend limits can’t cover the next request to X. Threadsift will try again {when}.",
    due: "The amount left under today’s X API spend limits can’t cover the next request to X. Threadsift will try again.",
  },
  "x-api-rate": {
    title: "Waiting for X…",
    until: "X is limiting requests. Threadsift will try again {when}.",
    due: "X is limiting requests. Threadsift will try again.",
  },
  "topic-busy": {
    title: "Waiting for the topic…",
    until: "This item’s topic is updating. Threadsift will try again {when}.",
    due: "This item’s topic is updating. Threadsift will try again.",
  },
} as const satisfies Record<WaitReason, Readonly<{ title: string; until: string; due: string }>>;

export function processingTitle({
  wait,
  digestOutcome,
}: Readonly<Pick<Item, "wait" | "digestOutcome">>): string {
  if (wait !== null) return WAITING[wait.reason].title;

  return digestOutcome === "pending" ? CARD_TITLES.digesting : CARD_TITLES.reading;
}

export const SORT_LABEL = "Newest saved first";
export const LOADING_LABEL = "Loading items…";

export const LOAD_MORE = "Load more";
export const LOADING_MORE = "Loading more…";
export const NEWEST_FIRST = "Newest first";
export const LOAD_FAILED = "Couldn’t load items.";

export const LOOK_SETTINGS_LABEL = "Look settings";
export const LIBRARY_LINK = "Library";
export const PAGES_NAV_LABEL = "Main pages";
export const MENU_LABEL = "Menu";
export const WORDMARK_LINK_LABEL = "Threadsift, Library";
export const INSTANCE_LABEL = "Instance";
export const BOT_SETUP_NAME = "Bot setup";

const SIGNED_IN_LINE = "Signed in to {host}";

export function signedInLine(host: string): string {
  return filled(SIGNED_IN_LINE, { host });
}

export const CLOSE_LABEL = "Close";
export const RESET_LABEL = "Reset look";

export const FONT_LOAD_FAILED = "Couldn’t load that font. Try choosing it again.";
export const LOOK_SAMPLE_TITLE = "How old documents stay readable";
export const LOOK_SAMPLE_TEXT =
  "A plain text file still opens 20 years later without the program that wrote it.";
export const RESET_NOTE =
  "Other signed-in browsers get the defaults on their next load. Theme and Layout stay the same.";

export const MATCH_SYSTEM_NOTES = {
  dark: "Using Dark now",
  light: "Using Light now",
} as const;

export const SEARCH_LABEL = "Search items";
export const SEARCH_PLACEHOLDER = "Title, post text, summary or tags";
export const SKIP_LABEL = "Skip to items";
export const RESIZE_RAIL_LABEL = "Resize filters pane";
export const RESIZE_LIST_LABEL = "Resize item list pane";
export const paneWidthText = (pixels: number): string => `${String(pixels)} pixels`;

export const FILTER_GROUPS = {
  source: "Source",
  read: "Read state",
  topic: "Topic",
  tag: "Tag",
} as const;

export const ALL_CHOICE = "All";

export const ALL_NAMED = {
  source: { one: "All, 1 item, any source", many: "All, {count} items, any source" },
  read: { one: "All, 1 item, any read state", many: "All, {count} items, any read state" },
} as const;

export const READ_LABELS: Readonly<Record<ReadState, string>> = {
  unread: "Unread",
  read: "Read",
};

export const READING_PROGRESS_LABEL = "Reached {percent}%";

export function readingProgressName(percent: number): string {
  return filled(READING_PROGRESS_LABEL, { percent: String(percent) });
}

export const ALL_ROWS = { topic: "Show all {count} topics", tag: "Show all {count} tags" } as const;
export const SHOW_FEWER = "Show fewer";
export const FILTERS_BUTTON = "Filters";
export const FILTERS_BUTTON_ACTIVE = "Filters ({count})";
export const CLEAR_FILTERS = "Clear filters";
export const ANY_CHOICE = { topic: "Any topic", tag: "Any tag" } as const;
const NAMED_OPTION = "{name} ({count})";

export function namedOption(name: string, count: number): string {
  return filled(NAMED_OPTION, { name, count: String(count) });
}

export const NO_ROWS = { topic: "No topics yet", tag: "No tags yet" } as const;

export const AI_SETTINGS_LINK = "AI settings";
export const CLEAR_ALL = "Clear search and filters";
export const CLEAR_SEARCH = "Clear search";

export const EMPTY_LIST = {
  heading: "No items yet",
  line: "Paste a link to keep it for reading.",
  firstRun: "Paste a link to keep it for reading. Digests need a provider.",
  noProvider: "Links can be saved now, but making digests needs a provider.",
} as const;

export const SOURCE_LABELS: Readonly<Record<Source, string>> = {
  reddit: "Reddit",
  x: "X",
  github: "GitHub",
  article: "Article",
  other: "Other",
};

const READING_TIME = "{minutes} min read";
const WORDS_PER_MINUTE = 238;

export function readingTimeLabel(words: number): string {
  return filled(READING_TIME, { minutes: String(Math.ceil(words / WORDS_PER_MINUTE)) });
}

const STARS_ONE = "{count} star";
const STARS_MANY = "{count} stars";

export function starsLabel(count: number): string {
  return plural(count, STARS_ONE, STARS_MANY);
}

export const SAVED_COMMENT = "Saved comment";

export const DIGEST_FAILED = "Digest failed";
export const DIGEST_UPDATE_FAILED = "Digest update failed";

export function digestFailureText(hasDigest: boolean): string {
  return hasDigest ? DIGEST_UPDATE_FAILED : DIGEST_FAILED;
}

export const FIELD_TEXT = {
  required: "This field is required.",
  legend: "Fields marked with * are required.",
  spoken: (label: string): string => `${label}: ${FIELD_TEXT.required}`,
  mark: " *",
} as const;

export const LOOK_MARK = "Aa";

export const DEMO_TEXT = {
  notice: "This is a read-only demo.",
  library: "This read-only demo has no items.",
  highlights: "This read-only demo has no highlights or notes.",
  proposals: "This read-only demo has no proposals.",
} as const;
