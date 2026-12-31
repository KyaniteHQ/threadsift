import { refreshedOf } from "../../../src/core/contract/fetch-results.ts";
import { HighlightsPageResponseSchema } from "../../../src/core/contract/highlights-page-wire.ts";
import type { HighlightsPage } from "../../../src/core/contract/highlights-page-wire.ts";
import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import {
  ItemDetailResponseSchema,
  ItemListResponseSchema,
  ItemPageResponseSchema,
  ItemResponseSchema,
  RelatedPickResponseSchema,
  SavedItemResponseSchema,
} from "../../../src/core/contract/item-route-wire.ts";
import type { ItemList, ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { SaveRefusalSchema } from "../../../src/core/contract/save-wire.ts";
import type { UnsavedCode } from "../../../src/core/contract/waiting-contract.ts";
import { call, parsedBody, parsedFrom, parsedOrGone, post, put } from "../base/calls.ts";
import { queryOf } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE, PASTE_DEADLINE } from "../base/write-deadlines.ts";

export type ItemChange = "added" | "refreshed" | "known" | "digest-retried";

export type SaveResult =
  | { readonly kind: "invalid" | "private" | "overtaken" | UnsavedCode }
  | Restoring
  | { readonly kind: "item"; readonly change: ItemChange; readonly item: Item };

export type ItemRead = Item | "gone";

export function fetchItem(id: number, signal?: AbortSignal): Promise<ItemRead> {
  return parsedOrGone(`/api/items/${id}/status`, ItemResponseSchema, ({ item }) => item, signal);
}

export function fetchItemDetail(id: number, signal: AbortSignal): Promise<ItemDetail | "gone"> {
  return parsedOrGone(`/api/v1/items/${id}`, ItemDetailResponseSchema, ({ item }) => item, signal);
}

export function fetchRelatedPick(id: number, signal: AbortSignal): Promise<boolean | "gone"> {
  return parsedOrGone(
    `/api/items/${id}/related-pick`,
    RelatedPickResponseSchema,
    ({ pending }) => pending,
    signal,
  );
}

export async function putOpened(id: number, database: string): Promise<boolean> {
  const { ok } = await call(put(DATABASE_WRITE_DEADLINE), `/api/items/${id}/opened`, {
    database,
    keepalive: true,
  });

  return ok;
}

const LIST_SORT: ItemSort = "new-first";

export function listPath(filters: Filters, cursor: string | null = null): string {
  return `/api/v1/items${queryOf({ ...filters, sort: LIST_SORT, cursor })}`;
}

export function fetchItems(filters: Filters, signal: AbortSignal): Promise<ItemList> {
  return parsedFrom("GET", listPath(filters), ItemListResponseSchema, { signal });
}

export function fetchItemsAfter(
  filters: Filters,
  cursor: string,
  signal: AbortSignal,
): Promise<ItemPage> {
  return parsedFrom("GET", listPath(filters, cursor), ItemPageResponseSchema, { signal });
}

export function fetchHighlights(
  cursor: string | null,
  signal: AbortSignal,
): Promise<HighlightsPage> {
  return parsedFrom("GET", `/api/highlights${queryOf({ cursor })}`, HighlightsPageResponseSchema, {
    signal,
  });
}

export async function saveLink({ url, replaces }: PasteTarget): Promise<SaveResult> {
  const response = await callUnlessRestoring(post(PASTE_DEADLINE), "/api/v1/items", {
    json: { url, replaces },
    tolerates: [400, 409],
  });

  if (isRestoring(response)) return RESTORING;

  if (response.status === 400) {
    const { code } = await parsedBody(response, SaveRefusalSchema);

    if (code === "gone") return { kind: code };

    return { kind: code === "refused-host" ? "private" : "invalid" };
  }

  if (response.status === 202) return { kind: "waiting" };

  if (response.status === 409) return { kind: "overtaken" };

  const { item } = await parsedBody(response, SavedItemResponseSchema);

  if (response.status === 201) return { kind: "item", change: "added", item };

  return { kind: "item", change: refreshedOf(true, item.fetch) ? "refreshed" : "known", item };
}

export async function regenerateDigest(id: number, database: string): Promise<SaveResult> {
  const response = await callUnlessRestoring(
    post(DATABASE_WRITE_DEADLINE),
    `/api/v1/items/${id}/digest`,
    { database },
  );

  if (isRestoring(response)) return RESTORING;

  const { item } = await parsedBody(response, ItemResponseSchema);

  return { kind: "item", change: "digest-retried", item };
}

interface PasteTarget {
  readonly url: string;
  readonly replaces?: string | undefined;
}

export type SaveTarget =
  | ({ readonly kind: "paste" } & PasteTarget)
  | { readonly kind: "digest"; readonly url: string; readonly id: number };
