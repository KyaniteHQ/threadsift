import {
  QueryClient,
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";
import type { QueryKey, QueryState } from "@tanstack/react-query";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { SearchReport } from "../../../src/core/contract/search-contract.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import { isSearching } from "../base/filters.ts";
import type { Filters, ListQuery } from "../base/filters.ts";
import {
  fetchHighlights,
  fetchHighlightsAfter,
  fetchItem,
  fetchItemDetail,
  fetchItems,
  fetchItemsAfter,
} from "./api.ts";
import type { ItemRead } from "./api.ts";
import { keepItems } from "./known-items.ts";
import { fetchTidyings } from "./tidying-api.ts";
import { fetchWaitingLinks } from "./waiting-api.ts";

const POLL_MS = 1000;
const SLOW_POLL_MS = 5000;
const FAST_POLLS = 10;
const WAIT_POLL_MAX_MS = 60_000;

const PAGED = {
  initialPageParam: "",
  getNextPageParam: ({ next }: Readonly<Pick<ItemPage, "next">>) => next,
  placeholderData: keepPreviousData,
  notifyOnChangeProps: "all",
} as const;

export function newQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: false,
        staleTime: Infinity,
        gcTime: 0,
        refetchOnReconnect: false,
        refetchOnWindowFocus: "always",
      },
    },
  });
}

export function readAgain(client: Readonly<QueryClient>, queryKey: QueryKey): void {
  void client.cancelQueries({ queryKey }, { revert: false, silent: true });
  void client.invalidateQueries({ queryKey });
}

export interface ListHead {
  readonly counts: FilterCounts;
  readonly search: SearchReport | null;
  readonly filters: ListQuery;
  readonly loadedAt: number;
}

export interface ListPage extends ItemPage {
  readonly head: ListHead | null;
}

export const LISTS = ["lists"] as const;
export const SEARCHES = [...LISTS, true] as const;

async function listPage(
  filters: ListQuery,
  cursor: string,
  signal: AbortSignal,
): Promise<ListPage> {
  if (cursor !== "") return { ...(await fetchItemsAfter(filters, cursor, signal)), head: null };

  const { items, next, counts, search = null } = await fetchItems(filters, signal);

  return { items, next, head: { counts, search, filters, loadedAt: Date.now() } };
}

export function listQuery(filters: ListQuery) {
  return infiniteQueryOptions({
    ...PAGED,
    queryKey: [...LISTS, isSearching(filters), filters],
    queryFn: async ({ client, pageParam, signal }) => {
      const page = await listPage(filters, pageParam, signal);

      keepItems(client, page.items);

      return page;
    },
  });
}

export function lookupQuery(id: number | null) {
  return queryOptions({
    queryKey: ["lookup", id],
    queryFn:
      id === null
        ? skipToken
        : async ({ client, signal }) => {
            const found = await fetchItem(id, signal);

            if (found !== "gone") keepItems(client, [found]);

            return found;
          },
  });
}

function pauseAfter({
  data,
  dataUpdateCount,
  errorUpdateCount,
}: Readonly<QueryState<ItemRead | null>>): number {
  const normal = dataUpdateCount + errorUpdateCount < FAST_POLLS ? POLL_MS : SLOW_POLL_MS;
  const wait = data === "gone" ? null : (data?.wait ?? null);

  return wait === null
    ? normal
    : Math.max(normal, Math.min(wait.retryAt - Date.now(), WAIT_POLL_MAX_MS));
}

export function statusQuery(
  id: number,
  read: (id: number, signal: AbortSignal) => Promise<ItemRead>,
) {
  return queryOptions<ItemRead | null>({
    queryKey: ["status", id],
    queryFn: ({ signal }) => read(id, signal),
    initialData: null,
    refetchInterval: ({ state }) => pauseAfter(state),
  });
}

export function detailQuery(id: number, quiet: (id: number) => Promise<void>) {
  return queryOptions({
    queryKey: ["detail", id],
    queryFn: async ({ signal }) => {
      await quiet(id);

      return fetchItemDetail(id, signal);
    },
  });
}

interface HighlightsPart extends Pick<HighlightsList, "entries" | "next"> {
  readonly head: Readonly<{ counts: HighlightsList["counts"]; query: Filters }> | null;
}

async function highlightsPart(
  filters: Filters,
  cursor: string,
  signal: AbortSignal,
): Promise<HighlightsPart> {
  if (cursor !== "") {
    return { ...(await fetchHighlightsAfter(filters, cursor, signal)), head: null };
  }

  const { entries, next, counts } = await fetchHighlights(filters, signal);

  return { entries, next, head: { counts, query: filters } };
}

export function highlightsQuery(filters: Filters) {
  return infiniteQueryOptions({
    ...PAGED,
    queryKey: ["highlights", filters],
    queryFn: ({ pageParam, signal }) => highlightsPart(filters, pageParam, signal),
    refetchOnWindowFocus: false,
  });
}

export const WAITING = queryOptions({
  queryKey: ["waiting-links"],
  queryFn: ({ signal }) => fetchWaitingLinks(signal),
  refetchInterval: ({ state: { data } }) =>
    data !== undefined &&
    (data.services.length > 0 || data.links.some(({ nextTryAt }) => nextTryAt !== null)) &&
    MINUTE_MS,
});

export const TIDYINGS = queryOptions({
  queryKey: ["tidyings"],
  queryFn: ({ signal }) => fetchTidyings(signal),
});
