import assert from "node:assert/strict";

import type { FilterCounts } from "../src/core/contract/filter-counts-contract.ts";
import { ItemSchema } from "../src/core/contract/item-wire.ts";
import type { Item } from "../src/core/contract/item-wire.ts";
import type { ListQuery } from "../web/src/filters.ts";
import type { ListState, Ready } from "../web/src/list-state.ts";

export const itemOf = (id: number, savedAt: number): Item =>
  ItemSchema.parse({
    id,
    source: "reddit",
    kind: "reddit-post",
    normalizedUrl: `https://example.com/${String(id)}`,
    originalUrl: `https://example.com/${String(id)}`,
    savedAt,
    title: `Item ${String(id)}`,
    shownTitle: `Item ${String(id)}`,
    digestTitle: null,
    digestTopic: null,
    digestTopicKey: null,
    digestTopicColor: null,
    digestOutcome: "none",
    digestFailure: null,
    readingProgress: null,
    readToEnd: false,
    author: null,
    community: null,
    fetchedAt: null,
    revision: 0,
    fetch: null,
    xNote: null,
    postedAt: null,
    language: null,
    description: null,
    excerpt: null,
    articleWords: null,
    firstKept: null,
    highlightLine: null,
    summary: null,
    tags: [],
    stars: null,
    commentCount: null,
    wait: null,
    image: null,
    fillable: false,
    linkOnly: false,
    status: "ready",
    reason: null,
    retry: null,
  });

export const COUNTS: FilterCounts = {
  providerSaved: false,
  total: 3,
  sources: [
    { key: "reddit", count: 2 },
    { key: "x", count: 1 },
  ],
  topics: [],
  tags: [],
};

export const NO_SEARCH: ListQuery = {
  view: "all",
  q: "",
  source: null,
  topic: null,
  tag: null,
  sort: "saved-newest",
};

export const OLDEST: ListQuery = { ...NO_SEARCH, sort: "saved-oldest" };

export const ready = (
  items: ReadonlyArray<Item>,
  next: string | null,
  filters = NO_SEARCH,
): Ready => ({
  status: "ready",
  known: items,
  items,
  still: [],
  undrawn: [],
  counts: COUNTS,
  loadedAt: 0,
  filters,
  next,
  more: "idle",
});

export const NO_OPENING = { acted: () => {}, fitted: () => {} } as const;

export function heldList(initial: ListState) {
  let list = initial;

  return {
    latest: {
      get current() {
        return list;
      },
    },
    setList: (change: (now: ListState) => ListState) => {
      list = change(list);
    },
  };
}

export function readyOf(list: Readonly<ListState>): Readonly<Ready> {
  if (list.status !== "ready") assert.fail(`the list is ${list.status}`);

  return list;
}

export const idsOf = (list: Readonly<ListState>): ReadonlyArray<number> =>
  readyOf(list).items.map(({ id }) => id);

export const since = ({ known }: Readonly<ListState>, ...written: ReadonlyArray<number>) => ({
  known,
  written: (id: number) => written.includes(id),
});
