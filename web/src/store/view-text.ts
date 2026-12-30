import type { ItemView } from "../../../src/core/contract/item-contract.ts";
import { filled } from "../base/filled.ts";
import { chosenCount, isSearching, viewOf } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { matchedCount } from "./list-counts.ts";
import type { Ready } from "./list-state.ts";

export const VIEWS_LABEL = "View";

export const VIEW_NAMES: Readonly<Record<ItemView, string>> = {
  "to-read": "To read",
  all: "All",
};

export const NEW_LABEL = "New";

const EMPTY_VIEW = {
  "to-read": "Nothing left to read.",
  all: "",
} as const satisfies Readonly<Record<ItemView, string>>;

const NO_MATCH = {
  "to-read": "No item to read matches",
  all: "No item matches",
} as const satisfies Readonly<Record<ItemView, string>>;

export function emptyViewText(filters: Readonly<Filters>): string {
  const view = viewOf(filters);

  if (isSearching(filters)) return `${NO_MATCH.all} “${filters.q.trim()}”.`;

  return chosenCount(filters) > 0 ? `${NO_MATCH[view]} these filters.` : EMPTY_VIEW[view];
}

export const WHOLE_LIBRARY = "Show all items";

const CLOSE_MATCHES = "Nothing matches all of these words. These are close.";
const BEST_MATCHES = "The {count} best matches";

export function searchHeading({
  search,
  items,
  counts,
  filters,
}: Readonly<Pick<Ready, "search" | "items" | "counts" | "filters">>): string | null {
  if (search === null) return null;
  if (search.close) return CLOSE_MATCHES;

  return items.length < matchedCount(counts, filters)
    ? filled(BEST_MATCHES, { count: String(items.length) })
    : null;
}
