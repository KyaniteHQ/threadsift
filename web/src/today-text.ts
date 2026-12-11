import { plural } from "./plural.ts";

export const TODAY_PAGE = {
  masthead: "Today",
  title: "Today",
  loading: "Loading today’s items…",
  loadFailed: "Couldn’t load today’s items.",
  loadMoreFailed: "Couldn’t load more items.",
  savedSince: "Newest first, since 00:00 UTC",
  savedEmptyHeading: "Nothing saved today",
  savedEmptyLine: "Items saved since 00:00 UTC appear here.",
  olderHeading: "One older item",
  olderNote: "Picked for today",
  olderEmptyHeading: "No older item to show",
  olderEmptyLine:
    "An item saved before today, with fetched content and not read to the end, appears here, one a day.",
  olderRestoringLine: "None is picked while a restore runs.",
} as const;

export function savedTodayLabel(count: number): string {
  return plural(count, "1 item saved today", "{count} items saved today");
}
