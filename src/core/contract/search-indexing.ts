export const SEARCH_INDEXING_CODE = "search-indexing";

export const SEARCH_INDEXING_RETRY_SECONDS = 60;

export const SEARCH_INDEXING_REFUSAL = {
  error:
    "Search is still indexing the library after an update, so it cannot answer yet. Send the request again in a minute.",
  code: SEARCH_INDEXING_CODE,
} as const;

export class SearchIndexing extends Error {}
