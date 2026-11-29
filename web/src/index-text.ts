import { plural } from "./plural.ts";

export const INDEX_PAGE = {
  masthead: "Index",
  title: "Index",
  loading: "Loading topics…",
  loadFailed: "Couldn’t load topics.",
  emptyHeading: "No topics yet",
  emptyLine: "A topic appears when Threadsift writes an item’s digest using a saved provider.",
  loadMoreFailed: "Couldn’t load more topics.",
  sort: "Alphabetical",
} as const;

const HEAD_ONE = "1 topic";
const HEAD_MANY = "{count} topics";

export function indexHeadLabel(total: number): string {
  return plural(total, HEAD_ONE, HEAD_MANY);
}
