import type { ItemView } from "../../src/core/contract/item-contract.ts";
import { filled } from "./filled.ts";
import { chosenCount, isSearching, viewOf } from "./filters.ts";
import type { Filters } from "./filters.ts";
import type { MarkTrouble } from "./marks.ts";

export const VIEWS_LABEL = "View";

export const VIEW_NAMES: Readonly<Record<ItemView, string>> = {
  "to-read": "To read",
  started: "Started",
  all: "All",
};

export const MARK_LABELS = { read: "Mark as read", unread: "Mark as unread" } as const;

const MARK_TROUBLE = {
  "not-marked": "“{title}” could not be marked.",
  unanswered: "No answer. “{title}” may not be marked.",
} as const satisfies Readonly<Record<Exclude<MarkTrouble, "no-route">, string>>;

export const OTHER_VERSION = {
  text: "This page and Threadsift have different versions.",
  reload: "Reload",
} as const;

export function markTroubleText(trouble: keyof typeof MARK_TROUBLE, title: string): string {
  return filled(MARK_TROUBLE[trouble], { title });
}

const EMPTY_VIEW = {
  "to-read": "Nothing left to read.",
  started: "No item is started.",
  all: "",
} as const satisfies Readonly<Record<ItemView, string>>;

const NO_MATCH = {
  "to-read": "No item to read matches",
  started: "No started item matches",
  all: "No item matches",
} as const satisfies Readonly<Record<ItemView, string>>;

export function emptyViewText(filters: Readonly<Filters>): string {
  const view = viewOf(filters);

  if (isSearching(filters)) return `${NO_MATCH[view]} “${filters.q.trim()}”.`;

  return chosenCount(filters) > 0 ? `${NO_MATCH[view]} these filters.` : EMPTY_VIEW[view];
}

export function wholeLibraryLabel(filters: Readonly<Filters>): string {
  return isSearching(filters) ? "Search all items" : "Show all items";
}
