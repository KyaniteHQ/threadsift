import { PROVIDER_FAILURES } from "../../../src/core/contract/digest-failure.ts";
import type { DigestFailure } from "../../../src/core/contract/digest-failure.ts";
import type { FetchFailure, TextDoubt } from "../../../src/core/contract/fetch-results.ts";
import type { FailureReason, Source } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { WaitReason } from "../../../src/core/contract/job-contract.ts";
import type { SharedKey } from "../../../src/core/contract/look-contract.ts";
import type { UnsavedCode } from "../../../src/core/contract/waiting-contract.ts";
import { WAITING_TRIED_HOURS } from "../../../src/core/contract/waiting-tries-span.ts";
import type { XReadNote } from "../../../src/core/contract/x-read-note.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";
import { X_NOTICES } from "./x-text.ts";
import type { XNoticeKey } from "./x-text.ts";

export const PASTE_LABEL = "Links to add";
export const PASTE_PLACEHOLDER = "Paste links";
export const CHOOSE_FILE = "Choose a file of links";
export const ADD_LABEL = "Add";
export const SAVING_LABEL = "Saving…";
export const SAVING_STATUS = "Saving the link and reading the page title…";

type NoteKey = Exclude<FetchFailure, "timeout" | "network">;

export type NoticeKey =
  | NoteKey
  | "empty"
  | "no-links"
  | "unread-file"
  | "invalid"
  | "failed"
  | "unreachable"
  | "unanswered"
  | "restoring"
  | "title-kept"
  | XNoticeKey
  | "private"
  | UnsavedCode
  | "overtaken";

export const INPUT_ERRORS: ReadonlySet<NoticeKey> = new Set([
  "empty",
  "no-links",
  "unread-file",
  "invalid",
  "private",
]);

const UNREACHABLE = "Can’t reach Threadsift";

export const NOTICES: Readonly<Record<NoticeKey, string>> = {
  empty: "Paste a link first.",
  "no-links": "This file has no links.",
  "unread-file": "Couldn’t read this file.",
  invalid: "Links must start with https:// or http://.",
  failed: "Couldn’t save this link.",
  unreachable: UNREACHABLE,
  unanswered: "Threadsift didn’t answer in time",
  restoring: "Couldn’t save during a restore",
  refused: "Saved without a title. This address isn’t reachable from the public internet.",
  unsupported: "Saved without a title. This link redirected to an address that isn’t a web page.",
  "redirect-limit": "Saved without a title. This link redirected too many times.",
  "redirect-stopped":
    "Saved without a title. Threadsift doesn’t follow redirects from other websites to Reddit or X.",
  status: "Saved without a title. The website answered with an error.",
  "no-title": "Saved without a title because the page has none.",
  unreadable: "Saved without a title. Couldn’t read the website’s answer.",
  "github-token":
    "Couldn’t update this item because GitHub rejected the saved token. Replace or remove it in Settings, then paste the link again.",
  ...X_NOTICES,
  "title-kept": "Couldn’t read a new title. Kept the saved one.",
  private: "Can’t save this link",
  gone: "No page at this address",
  waiting: "Not saved yet",
  overtaken: "Nothing was saved",
};

const FROM_YOUR_BROWSER = "Open the page and save it with the browser extension.";

const MAYBE_CUT = `This may not be the whole article, because the page asks you to sign in or subscribe. If you can open all of it, save it with the browser extension.`;

const KEPT_TEXT = "Kept the saved text.";

export const DOUBTS: Readonly<Record<TextDoubt, Readonly<{ kept: string; fresh: string }>>> = {
  "no-text": {
    kept: `The page had no article text this time. ${KEPT_TEXT}`,
    fresh: "Saved without text. The page has no article text that Threadsift can read.",
  },
  "too-large": {
    kept: `The page is too large to read. ${KEPT_TEXT}`,
    fresh: "Saved without text. The page is too large to read.",
  },
  wall: {
    kept: `The website showed a robot check or sign-in page. ${KEPT_TEXT}`,
    fresh: `Saved without text. The website showed a robot check or sign-in page. ${FROM_YOUR_BROWSER}`,
  },
  cut: {
    kept: MAYBE_CUT,
    fresh: MAYBE_CUT,
  },
  shorter: {
    kept: `The page now has less than half of the saved text. ${KEPT_TEXT}`,
    fresh: "The page now has less than half of the text it had.",
  },
  "sent-shorter": {
    kept: `The page sent to Threadsift has less than half of the saved text. ${KEPT_TEXT}`,
    fresh: "The page sent to Threadsift has less than half of the text it had.",
  },
};

export const USE_NEW_TEXT = "Use the new text";

const LOST_ONE = "1 highlight lost its place because the text changed.";
const LOST_MANY = "{count} highlights lost their place because the text changed.";

export function lostHighlightsText(count: number): string | null {
  return count === 0 ? null : plural(count, LOST_ONE, LOST_MANY);
}

export function noticeDetail(key: NoticeKey): string | null {
  return NOTICE_DETAILS[key] ?? null;
}

export function noticeLine(key: NoticeKey): string {
  const detail = noticeDetail(key);

  return detail === null ? NOTICES[key] : `${NOTICES[key]}. ${detail}`;
}

const NOTICE_DETAILS: Readonly<Partial<Record<NoticeKey, string>>> = {
  restoring:
    "Nothing was saved. Press Try again after the restore finishes, or cancel it under Backup in Settings.",
  private: "This address isn’t reachable from the public internet, so Threadsift won’t fetch it.",
  gone: "Nothing was saved. The link is under Waiting links in the library, where you can fix or remove it.",
  waiting: `Couldn’t open this link. Threadsift tries again for ${String(WAITING_TRIED_HOURS)} hours and saves it when it opens.`,
  overtaken: "This waiting link was removed or changed at the same time.",
};

export const MAYBE_PRIVATE = "If it is private, add a GitHub token in Settings.";

export const TEXT_OWED = "Text not read yet.";

export const LAST_TRIED = "Last tried {when}.";

export const TOKEN_REFUSED = {
  message: "Couldn’t update this item because GitHub rejected the saved token.",
  link: "Open Settings",
} as const;

export const PASTE_OPEN = "Open";
export const STOP_LABEL = "Stop";

export const DISMISS_LABEL = "Dismiss";
export const RETRY_LABEL = "Try again";

export const NO_PAGE = {
  unreachable: UNREACHABLE,
  notLoaded: "Couldn’t load this page",
} as const;

export const CARD_TITLES = {
  reading: "Reading the link…",
  digesting: "Making the digest…",
  digested: "Added with digest",
  added: "Added",
  refreshed: "Refreshed",
  unchanged: "Already saved",
  redigested: "Digest made",
} as const;

const FAILURE_TITLES: Readonly<Record<FailureReason, string>> = {
  timeout: "The website didn’t answer in time",
  network: "Couldn’t reach the website",
  "gave-up": "Couldn’t read the link",
  "rate-limited": "Couldn’t update this item because GitHub or X kept limiting requests",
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
  "x-verify": {
    title: "Waiting for X…",
    until: "X isn’t answering or is limiting requests. Threadsift will try again {when}.",
    due: "X isn’t answering or is limiting requests. Threadsift will try again.",
  },
  "x-api-budget": {
    title: "Waiting for the next UTC day…",
    until:
      "Today’s X API spend limit doesn’t leave enough for the next request. Threadsift will try again {when}.",
    due: "Today’s X API spend limit doesn’t leave enough for the next request. Threadsift will try again.",
  },
  "x-api-rate": {
    title: "Waiting for X…",
    until: "X is limiting requests. Threadsift will try again {when}.",
    due: "X is limiting requests. Threadsift will try again.",
  },
} as const satisfies Record<WaitReason, Readonly<{ title: string; until: string; due: string }>>;

export function processingTitle({
  wait,
  digestOutcome,
}: Readonly<Pick<Item, "wait" | "digestOutcome">>): string {
  if (wait !== null) return WAITING[wait.reason].title;

  return digestOutcome === "pending" ? CARD_TITLES.digesting : CARD_TITLES.reading;
}

export const LOADING_LABEL = "Loading items…";

export const ITEMS_LABEL = "Items";

export const LOAD_MORE = "Show more";
export const LOADING_MORE = "Loading more…";
export const LOAD_FAILED = "Couldn’t load items.";

export const LOOK_SETTINGS_LABEL = "Look settings";
export const LIBRARY_LINK = "Library";
export const PAGES_NAV_LABEL = "Main pages";
export const MENU_LABEL = "Menu";
export const WORDMARK_LINK_LABEL = "Threadsift, Library";
export const BOT_SETUP_NAME = "Bot setup";

const HELP_NAME = "About {name}";

export function helpName(name: string): string {
  return filled(HELP_NAME, { name });
}

export const CLOSE_LABEL = "Close";
export const RESET_LABEL = "Reset look";

export const RESET_NOTE =
  "Other signed-in browsers get the defaults when Threadsift is opened or seen again there. Theme and Sort order stay the same.";

export const NOT_SAVED: Readonly<Record<SharedKey, string>> = {
  style: "Couldn’t save Style. Choose it again.",
  theme: "Couldn’t save Theme. Choose it again.",
  width: "Couldn’t save Text width. Choose it again.",
  images: "Couldn’t save Card images. Choose it again.",
};

export const MATCH_SYSTEM_NOTES = {
  dark: "Using Dark now",
  light: "Using Light now",
} as const;

export const SEARCH_LABEL = "Search items";
export const SEARCH_PLACEHOLDER = "Search your library";
export const MESSAGES_LABEL = "Messages";
export const SKIP_LABEL = "Skip to items";

export const FILTER_GROUPS = {
  source: "Source",
  topic: "Topic",
  tag: "Tag",
} as const;

export const ANY_SOURCE = "Any source";
export const ANY_TAG = "Any tag";

export const MORE_TOPICS = "More topics";
export const FEWER_TOPICS = "Fewer topics";
export const FILTER_DIALOG = {
  open: "Filter",
  title: "Filter and sort",
  done: "Show items",
} as const;
export const FILTERS_LOADING = "Loading filters…";
export const CLEAR_FILTERS = "Clear filters";
const REMOVE_FILTER = "Remove {name}";

export function removeFilterLabel(name: string): string {
  return filled(REMOVE_FILTER, { name });
}

export const NO_TOPICS = "No topics yet";
const TOPIC_LINK = "All items in {name}";

export function topicLinkLabel(name: string): string {
  return filled(TOPIC_LINK, { name });
}

const TAG_LINK = "All items tagged {name}";

export function tagLinkLabel(name: string): string {
  return filled(TAG_LINK, { name });
}

export const AI_SETTINGS_LINK = "AI settings";
export const CLEAR_ALL = "Clear search and filters";
export const CLEAR_SEARCH = "Clear search";

export const EMPTY_LIST = {
  heading: "No items yet",
  line: "Paste links to Reddit posts, X posts, GitHub repositories or articles.",
  add: "Add links",
  noProvider: "You can save links now, but digests need a provider.",
} as const;

export const SOURCE_LABELS: Readonly<Record<Source, string>> = {
  reddit: "Reddit",
  x: "X",
  github: "GitHub",
  article: "Article",
  other: "Other",
};

const STARS_ONE = "{count} star";
const STARS_MANY = "{count} stars";

export function starsLabel(count: number): string {
  return plural(count, STARS_ONE, STARS_MANY);
}

export const SAVED_COMMENT = "Saved comment";

const DIGEST_FAILED = "Digest failed";
const DIGEST_UPDATE_FAILED = "Digest update failed";

const DIGEST_OWED = "Not sorted yet";

export function digestFailureText(failure: DigestFailure, hasDigest: boolean): string {
  if (hasDigest) return DIGEST_UPDATE_FAILED;

  return [...PROVIDER_FAILURES, "provider-unset"].includes(failure) ? DIGEST_OWED : DIGEST_FAILED;
}

export const DIGEST_FAILURE_CAUSES = {
  "key-refused":
    "The provider rejected its key or sign-in. Check it in Settings. Threadsift tries again every day.",
  "provider-down": "The provider was busy or didn’t answer. Threadsift tries again every day.",
  "text-refused":
    "The provider’s content filter refused this item’s text. Another model or provider may accept it.",
  "answer-unusable": "The provider didn’t return a usable digest. Another model may do better.",
  "model-unusable":
    "The provider rejected the saved model or effort level. Change it in Settings. Threadsift tries again every day.",
  "provider-unset": "The provider isn’t set up or can’t be used. Check it in Settings.",
  "text-unreadable": "Threadsift couldn’t read this item’s saved text from storage.",
  "text-too-long": "This item’s title and details alone are too long for the provider.",
  "text-empty": "This item has no readable text or comments for a digest.",
  "gave-up": "Threadsift ran out of tries with no recorded reason. It may work later.",
  interrupted: "This digest is unfinished. Run it again to finish it.",
} as const satisfies Readonly<Record<DigestFailure, string>>;

export const FIELD_TEXT = {
  required: "This field is required.",
  legend: "Fields marked with * are required.",
  spoken: (label: string): string => `${label}: ${FIELD_TEXT.required}`,
  mark: " *",
  saved: "Saved",
} as const;

export const LOOK_MARK = "Aa";

export const DEMO_TEXT = {
  notice: "This is a read-only demo.",
  library: "This read-only demo has no items.",
  highlights: "This read-only demo has no highlights or notes.",
} as const;

export const OTHER_VERSION = {
  text: "This page is from a different version of Threadsift.",
  reload: "Reload",
} as const;
