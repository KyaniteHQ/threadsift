import {
  QueryClient,
  infiniteQueryOptions,
  notifyManager,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";
import type { InfiniteData, Query, QueryCache, QueryKey, QueryState } from "@tanstack/react-query";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { SearchReport } from "../../../src/core/contract/search-contract.ts";
import type { WaitingHead, WaitingPage } from "../../../src/core/contract/waiting-contract.ts";
import { clamp } from "../base/clamp.ts";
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
import { precedes } from "./list-order.ts";
import { fetchTidyings } from "./tidying-api.ts";
import { fetchWaitingLinks, fetchWaitingLinksAfter } from "./waiting-api.ts";

const POLL_MS = 1000;
const SLOW_POLL_MS = 5000;
const FAST_POLLS = 10;
const WAIT_POLL_MAX_MS = 60_000;

function dropLeftQueries(cache: Readonly<QueryCache>): void {
  cache.subscribe(({ type, query }) => {
    if (type !== "observerRemoved") return;

    queueMicrotask(() => {
      if (query.getObserversCount() === 0) cache.remove(query);
    });
  });
}

const owing = new WeakSet<Query>();

function readOwed(client: Readonly<QueryClient>): void {
  client.getQueryCache().subscribe(({ query }: Readonly<{ query: Query }>) => {
    if (query.state.fetchStatus !== "idle" || !owing.has(query)) return;

    notifyManager.schedule(() => {
      setTimeout(() => {
        if (owing.delete(query)) readOnceMore(client, query.queryKey);
      });
    });
  });
}

export function newQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: false,
        staleTime: Infinity,
        gcTime: 0,
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
      },
    },
  });

  dropLeftQueries(client.getQueryCache());
  readOwed(client);

  return client;
}

export function readAgain(client: Readonly<QueryClient>, queryKey: QueryKey): void {
  for (const query of client.getQueryCache().findAll({ queryKey })) owing.delete(query);

  void client.cancelQueries({ queryKey }, { revert: false, silent: true });
  void client.invalidateQueries({ queryKey });
}

export function readOnceMore(client: Readonly<QueryClient>, queryKey: QueryKey): void {
  for (const query of client.getQueryCache().findAll({ queryKey })) {
    if (query.state.fetchStatus === "idle") {
      owing.delete(query);
      void client.invalidateQueries({ queryKey: query.queryKey, exact: true });
    } else {
      owing.add(query);
    }
  }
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
export const DETAILS = ["detail"] as const;
export const HIGHLIGHTS = ["highlights"] as const;

export type Lists = InfiniteData<ListPage, Place>;

interface Place {
  readonly cursor: string;
  readonly page: number;
}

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
  const queryKey = [...LISTS, isSearching(filters), filters] as const;

  return infiniteQueryOptions({
    queryKey,
    initialPageParam: { cursor: "", page: 0 },
    getNextPageParam: ({ next }: ListPage, { length }): Place | null =>
      next === null ? null : { cursor: next, page: length },
    queryFn: async ({ client, pageParam: { cursor, page }, signal }) => {
      const askedAt = performance.now();
      const loaded = client.getQueryData<Lists>(queryKey)?.pages;
      const edge = page + 1 === loaded?.length ? loaded.at(-1)?.items.at(-1) : undefined;

      const covering = async (read: ListPage): Promise<ListPage> => {
        const last = read.items.at(-1);

        if (read.next === null || edge === undefined || last === undefined) return read;
        if (!precedes(filters.sort, last, edge)) return read;

        const { items, next } = await fetchItemsAfter(filters, read.next, signal);

        return covering({ ...read, items: [...read.items, ...items], next });
      };

      const read = await covering(await listPage(filters, cursor, signal));

      signal.throwIfAborted();
      keepItems(client, read.items, askedAt);

      return read;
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
            const askedAt = performance.now();
            const found = await fetchItem(id, signal);

            signal.throwIfAborted();
            if (found !== "gone") keepItems(client, [found], askedAt);

            return found;
          },
  });
}

type Status = QueryState<ItemRead | null>;

const answeredAt = ({ dataUpdatedAt, errorUpdatedAt }: Readonly<Status>) =>
  Math.max(dataUpdatedAt, errorUpdatedAt);

function pauseAfter(state: Readonly<Status>): number {
  const { data, dataUpdateCount, errorUpdateCount } = state;
  const normal = dataUpdateCount + errorUpdateCount < FAST_POLLS ? POLL_MS : SLOW_POLL_MS;
  const wait = data === "gone" ? null : (data?.wait ?? null);

  return wait === null ? normal : clamp(wait.retryAt - answeredAt(state), normal, WAIT_POLL_MAX_MS);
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
    refetchOnWindowFocus: ({ state }) =>
      Date.now() >= answeredAt(state) + pauseAfter(state) && "always",
  });
}

export function detailQuery(id: number | null, quiet: (id: number) => Promise<void>) {
  return queryOptions({
    queryKey: [...DETAILS, id],
    queryFn:
      id === null
        ? skipToken
        : async ({ signal }) => {
            await quiet(id);

            return fetchItemDetail(id, signal);
          },
    retryOnMount: false,
  });
}

export function editDetail(
  client: Readonly<QueryClient>,
  id: number,
  itemRevision: number | null,
  change: (detail: ItemDetail) => ItemDetail,
): void {
  const queryKey = [...DETAILS, id];
  const query = client.getQueryCache().find<ItemDetail | "gone">({ queryKey });
  const held = query?.state.data;

  if (query === undefined || held === undefined || held === "gone") return;

  const { revision } = held;
  const follows = itemRevision === null || itemRevision <= revision + 1;
  const { status, fetchStatus } = query.state;

  query.setState({
    data: { ...change(held), revision: follows ? (itemRevision ?? revision) : revision },
  });

  if (fetchStatus !== "idle" || status === "error" || !follows) readAgain(client, queryKey);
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
    queryKey: [...HIGHLIGHTS, filters],
    initialPageParam: "",
    getNextPageParam: ({ next }: HighlightsPart) => next,
    queryFn: ({ pageParam, signal }) => highlightsPart(filters, pageParam, signal),
  });
}

interface WaitingPart extends WaitingPage {
  readonly head: WaitingHead | null;
}

export type WaitingRead = InfiniteData<WaitingPart, Place>;

const keptLinks = new Set<string>();

export function keepWaitingLink(url: string): () => void {
  keptLinks.add(url);

  return () => {
    keptLinks.delete(url);
  };
}

const holdsKept = ({ links }: Readonly<WaitingPart>) => links.some(({ url }) => keptLinks.has(url));

async function waitingPart(cursor: string, signal: AbortSignal): Promise<WaitingPart> {
  if (cursor !== "") return { ...(await fetchWaitingLinksAfter(cursor, signal)), head: null };

  const { links, next, ...head } = await fetchWaitingLinks(signal);

  return { links, next, head };
}

const WAITING_KEY = ["waiting-links"] as const;

export const WAITING = infiniteQueryOptions({
  queryKey: WAITING_KEY,
  initialPageParam: { cursor: "", page: 0 },
  getNextPageParam: ({ next }: WaitingPart, { length }): Place | null =>
    next === null ? null : { cursor: next, page: length },
  queryFn: async ({ client, pageParam: { cursor, page }, signal }) => {
    const loaded = client.getQueryData<WaitingRead>(WAITING_KEY)?.pages;
    const kept =
      page + 1 === loaded?.length ? loaded.findLast((part) => holdsKept(part)) : undefined;
    const end = kept === undefined ? Infinity : Number(kept.next ?? 0);

    const covering = async (read: WaitingPart): Promise<WaitingPart> => {
      if (read.next === null || Number(read.next) <= end || holdsKept(read)) return read;

      const { links, next } = await fetchWaitingLinksAfter(read.next, signal);

      return covering({ ...read, links: [...read.links, ...links], next });
    };

    return covering(await waitingPart(cursor, signal));
  },
});

export const TIDYINGS = queryOptions({
  queryKey: ["tidyings"],
  queryFn: ({ signal }) => fetchTidyings(signal),
});
