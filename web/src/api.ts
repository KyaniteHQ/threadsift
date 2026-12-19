import type { ZodType } from "zod";

import { ErrorResponseSchema } from "../../src/core/contract/error-wire.ts";
import { refreshedOf } from "../../src/core/contract/fetch-results.ts";
import {
  HighlightsListResponseSchema,
  HighlightsPageResponseSchema,
} from "../../src/core/contract/highlights-page-wire.ts";
import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import {
  ItemDetailResponseSchema,
  ItemListResponseSchema,
  ItemPageResponseSchema,
  ItemResponseSchema,
  RelatedPickResponseSchema,
  SavedItemResponseSchema,
} from "../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ReadingProgressRequest } from "../../src/core/contract/reading-progress.ts";
import {
  OverviewRetryResponseSchema,
  TopicPageSchema,
} from "../../src/core/contract/topic-overview-contract.ts";
import type { Overview, TopicPage } from "../../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../../src/core/contract/topic-path.ts";
import {
  callOk,
  del,
  parsedBody,
  parsedFrom,
  parsedOrGone,
  parsedOrNull,
  post,
  put,
  withCursor,
} from "./calls.ts";
import { queryOf } from "./filters.ts";
import type { Filters, ListQuery } from "./filters.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "./unavailable.ts";
import type { Restoring } from "./unavailable.ts";
import { DATABASE_WRITE_DEADLINE_MS, PASTE_DEADLINE_MS } from "./write-deadlines.ts";

export type ItemChange = "added" | "refreshed" | "known" | "digest-retried";

export type SaveResult =
  | { readonly kind: "invalid" }
  | { readonly kind: "private" }
  | Restoring
  | { readonly kind: "item"; readonly change: ItemChange; readonly item: Item };

export function fetchItem(id: number, signal?: AbortSignal): Promise<Item | "gone"> {
  return parsedOrGone(`/api/items/${id}/status`, ItemResponseSchema, ({ item }) => item, signal);
}

export function fetchItemDetail(id: number, signal: AbortSignal): Promise<ItemDetail | "gone"> {
  return parsedOrGone(`/api/items/${id}`, ItemDetailResponseSchema, ({ item }) => item, signal);
}

export function fetchRelatedPick(id: number, signal: AbortSignal): Promise<boolean | "gone"> {
  return parsedOrGone(
    `/api/items/${id}/related-pick`,
    RelatedPickResponseSchema,
    ({ pending }) => pending,
    signal,
  );
}

export async function putReadingProgress(
  id: number,
  request: Readonly<ReadingProgressRequest>,
  { keepalive, signal }: Readonly<{ keepalive: boolean; signal: AbortSignal | undefined }>,
): Promise<Item | "stale"> {
  const response = await callOk(
    put(DATABASE_WRITE_DEADLINE_MS),
    `/api/items/${id}/reading-progress`,
    {
      json: request,
      keepalive,
      signal,
      tolerates: [409],
    },
  );

  return response.status === 409 ? "stale" : (await parsedBody(response, ItemResponseSchema)).item;
}

function filteredReads<Query extends Filters>() {
  return <List, Page>(path: string, list: ZodType<List>, page: ZodType<Page>) => ({
    first: (filters: Readonly<Query>, signal: AbortSignal): Promise<List> =>
      parsedFrom("GET", `${path}${queryOf(filters)}`, list, { signal }),
    after: (filters: Readonly<Query>, cursor: string, signal: AbortSignal): Promise<Page> =>
      parsedFrom("GET", `${path}${queryOf(filters, cursor)}`, page, { signal }),
  });
}

export const { first: fetchItems, after: fetchItemsAfter } = filteredReads<ListQuery>()(
  "/api/items",
  ItemListResponseSchema,
  ItemPageResponseSchema,
);

export const { first: fetchHighlights, after: fetchHighlightsAfter } = filteredReads<Filters>()(
  "/api/highlights",
  HighlightsListResponseSchema,
  HighlightsPageResponseSchema,
);

export type TopicRead =
  | { readonly outcome: "found"; readonly page: TopicPage }
  | { readonly outcome: "missing" };

export async function fetchTopicPage(
  key: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<TopicRead> {
  const page = await parsedOrNull(
    "GET",
    withCursor(topicApiPath(key), cursor),
    TopicPageSchema,
    404,
    { signal },
  );

  return page === null ? { outcome: "missing" } : { outcome: "found", page };
}

type OverviewRetry =
  | { readonly kind: "started"; readonly overview: Overview }
  | { readonly kind: "refused" }
  | Restoring;

export async function retryTopicOverview(key: string, database: string): Promise<OverviewRetry> {
  const response = await callUnlessRestoring(
    post(DATABASE_WRITE_DEADLINE_MS),
    `${topicApiPath(key)}/overview`,
    { tolerates: [409], database },
  );

  if (isRestoring(response)) return RESTORING;

  if (response.status === 409) return { kind: "refused" };

  const { overview } = await parsedBody(response, OverviewRetryResponseSchema);

  return { kind: "started", overview };
}

export async function saveLink(url: string): Promise<SaveResult> {
  const response = await callUnlessRestoring(post(PASTE_DEADLINE_MS), "/api/items", {
    json: { url },
    tolerates: [400],
  });

  if (isRestoring(response)) return RESTORING;

  if (response.status === 400) {
    const { fetch: refusal } = await parsedBody(response, ErrorResponseSchema);

    return { kind: refusal === "refused" ? "private" : "invalid" };
  }

  const { item } = await parsedBody(response, SavedItemResponseSchema);

  if (response.status === 201) return { kind: "item", change: "added", item };

  return { kind: "item", change: refreshedOf(true, item.fetch) ? "refreshed" : "known", item };
}

export async function removeItem(id: number, database: string): Promise<void> {
  await callOk(del(DATABASE_WRITE_DEADLINE_MS), `/api/items/${id}`, {
    tolerates: [404],
    database,
  });
}

export async function regenerateDigest(id: number, database: string): Promise<SaveResult> {
  const response = await callUnlessRestoring(
    post(DATABASE_WRITE_DEADLINE_MS),
    `/api/items/${id}/digest`,
    { database },
  );

  if (isRestoring(response)) return RESTORING;

  const { item } = await parsedBody(response, ItemResponseSchema);

  return { kind: "item", change: "digest-retried", item };
}

export type SaveTarget =
  | { readonly kind: "paste"; readonly url: string }
  | { readonly kind: "digest"; readonly url: string; readonly id: number };
