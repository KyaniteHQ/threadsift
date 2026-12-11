import { useEffect } from "react";

import {
  DayChangedSchema,
  TodayListResponseSchema,
  TodayPageResponseSchema,
} from "../../src/core/contract/today-contract.ts";
import type { TodayList, TodayPage } from "../../src/core/contract/today-contract.ts";
import { callOk, parsedBody, parsedFrom, withCursor } from "./calls.ts";
import { usePagedRead } from "./use-paged-read.ts";
import type { Paged, PagedReady, PagedReads } from "./use-paged-read.ts";

const TODAY_PATH_API = "/api/today";

const DAY_CHANGED_STATUS = 409;

type Shown = TodayList & { readonly readAt: number; readonly dayChanged: boolean };

type Added = TodayPage & { readonly dayChanged: boolean };

const TODAY_READS: PagedReads<Shown, Added> = {
  first: async (signal) => ({
    ...(await parsedFrom("GET", TODAY_PATH_API, TodayListResponseSchema, { signal })),
    readAt: Date.now(),
    dayChanged: false,
  }),
  after: async (cursor, signal) => {
    const response = await callOk("GET", withCursor(TODAY_PATH_API, cursor), {
      signal,
      tolerates: [DAY_CHANGED_STATUS],
    });

    if (response.status === DAY_CHANGED_STATUS) {
      await parsedBody(response, DayChangedSchema);

      return { items: [], next: null, dayChanged: true };
    }

    return { ...(await parsedBody(response, TodayPageResponseSchema)), dayChanged: false };
  },
};

export type TodayState = Paged<Shown>;

export type TodayReady = PagedReady<Shown>;

function withMoreItems(shown: Readonly<Shown>, added: Readonly<Added>): Shown {
  return {
    ...shown,
    items: [...shown.items, ...added.items],
    next: added.next,
    dayChanged: added.dayChanged,
  };
}

export function useTodayPage() {
  const paged = usePagedRead(TODAY_READS, withMoreItems);
  const { state, retry } = paged;
  const dayChanged = state.status === "ready" && state.dayChanged;

  useEffect(() => {
    if (dayChanged) void retry();
  }, [dayChanged, retry]);

  return paged;
}
