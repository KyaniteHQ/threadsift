import type { ItemView } from "../../../src/core/contract/item-contract.ts";
import { chosenCount, isSearching, viewOf } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import type { MarkTrouble } from "./marks.ts";

export const VIEWS_LABEL = "View";

export const VIEW_NAMES: Readonly<Record<ItemView, string>> = {
  "to-read": "To read",
  started: "Started",
  all: "All",
};

export const MARK_LABELS = { read: "Mark as read", unread: "Mark as unread" } as const;

export const MARK_TROUBLE = {
  "not-marked": "Couldn’t mark “{title}”.",
  unanswered: "Threadsift didn’t answer, so “{title}” may not be marked.",
} as const satisfies Readonly<Record<Exclude<MarkTrouble, "no-route">, string>>;

const EMPTY_VIEW = {
  "to-read": "Nothing left to read.",
  started: "No started items.",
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
