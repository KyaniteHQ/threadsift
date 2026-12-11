import {
  TodayListResponseSchema,
  TodayPageResponseSchema,
} from "../../src/core/contract/today-contract.ts";
import type { TodayList, TodayPage } from "../../src/core/contract/today-contract.ts";
import { parsedFrom, withCursor } from "./calls.ts";
import { usePagedRead } from "./use-paged-read.ts";
import type { Paged, PagedReady, PagedReads } from "./use-paged-read.ts";

const TODAY_PATH_API = "/api/today";

const TODAY_READS: PagedReads<TodayList, TodayPage> = {
  first: (signal) => parsedFrom("GET", TODAY_PATH_API, TodayListResponseSchema, { signal }),
  after: (cursor, signal) =>
    parsedFrom("GET", withCursor(TODAY_PATH_API, cursor), TodayPageResponseSchema, { signal }),
};

export type TodayState = Paged<TodayList>;

export type TodayReady = PagedReady<TodayList>;

function withMoreItems(shown: Readonly<TodayList>, added: Readonly<TodayPage>): TodayList {
  return { ...shown, items: [...shown.items, ...added.items], next: added.next };
}

export function useTodayPage() {
  return usePagedRead(TODAY_READS, withMoreItems);
}
