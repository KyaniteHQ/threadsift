import type { Dispatch, SetStateAction } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item, ListItem } from "../../src/core/contract/item-wire.ts";
import type { ReadingProgress } from "../../src/core/contract/reading-progress.ts";
import { isEmptyResult, isFiltered, queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { countedWith } from "./list-counts.ts";
import { precedes } from "./list-paging.ts";
import type { More } from "./list-paging.ts";
import type { Ticket } from "./use-ticket.ts";

export type ListState =
  | { readonly status: "loading"; readonly known: ReadonlyArray<ListItem> }
  | {
      readonly status: "failed";
      readonly known: ReadonlyArray<ListItem>;
      readonly counts: FilterCounts | null;
    }
  | {
      readonly status: "ready";
      readonly known: ReadonlyArray<ListItem>;
      readonly items: ReadonlyArray<ListItem>;
      readonly counts: FilterCounts;
      readonly loadedAt: number;
      readonly filters: ListQuery;
      readonly next: string | null;
      readonly more: More | "reload-failed";
    };

export type Ready = Extract<ListState, { readonly status: "ready" }>;

export type SetList = Dispatch<SetStateAction<ListState>>;

export interface Wiring {
  readonly setList: SetList;
  readonly ticket: Ticket;
}

export function readFor(list: Readonly<ListState>, query: string): list is Ready {
  return list.status === "ready" && queryOf(list.filters) === query;
}

export function answeredFilters(list: Readonly<ListState>, asked: Readonly<ListQuery>): ListQuery {
  return list.status === "ready" ? list.filters : asked;
}

export function hasRows(list: Readonly<ListState>): boolean {
  return list.status !== "ready" || !isEmptyResult(list.items.length, list.next);
}

function replaced(
  items: ReadonlyArray<ListItem>,
  item: Readonly<ListItem>,
): ReadonlyArray<ListItem> {
  const at = items.findIndex((row) => row.id === item.id);
  return at < 0 ? items : items.with(at, item);
}

function placed(list: Readonly<Ready>, item: Readonly<ListItem>): ReadonlyArray<ListItem> {
  const { items } = list;

  const changed = replaced(items, item);
  if (changed !== items) return changed;

  const last = items.at(-1);
  const { sort } = list.filters;

  if (list.next !== null && last !== undefined && precedes(sort, last, item)) return items;

  const at = items.findIndex((current) => precedes(sort, item, current));

  return at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at)];
}

function withItem(
  list: Readonly<ListState>,
  before: Readonly<Item> | undefined,
  item: Readonly<ListItem>,
  place: boolean,
): ListState {
  const known = before === undefined ? [item, ...list.known] : replaced(list.known, item);

  if (list.status !== "ready") return { ...list, known };

  const insert = place && !isFiltered(list.filters);
  const items =
    list.items === list.known && before !== undefined
      ? known
      : insert
        ? placed(list, item)
        : replaced(list.items, item);

  return {
    ...list,
    known,
    items,
    counts: insert ? countedWith(list.counts, before, item) : list.counts,
  };
}

export function withKnown(
  list: Readonly<ListState>,
  item: Readonly<Item>,
  saved: "new" | "known" = "known",
): ListState {
  const current = list.known.find((known) => known.id === item.id);
  const known = {
    language: null,
    description: null,
    excerpt: null,
    articleWords: null,
    firstKept: null,
    highlightLine: null,
    summary: null,
    tags: [],
    ...current,
    ...item,
  };
  return withItem(
    list,
    current,
    known,
    saved === "new" && list.status === "ready" && list.filters.sort === "saved-newest",
  );
}

export function neighbours(list: Readonly<ListState>, openId: number | null) {
  const items = list.status === "ready" ? list.items : [];
  const at = openId === null ? -1 : items.findIndex((item) => item.id === openId);

  return {
    previous: (at < 0 ? items.at(-1) : items[at - 1])?.id ?? null,
    next: items[at + 1]?.id ?? null,
  };
}

export function survivorOf(list: Readonly<ListState>, id: number): number | null {
  const { next, previous } = neighbours(list, id);
  return next ?? previous;
}

export function withoutItem(list: Readonly<ListState>, id: number): ListState {
  const known = list.known.filter((item) => item.id !== id);

  return list.status === "ready"
    ? { ...list, known, items: list.items.filter((item) => item.id !== id) }
    : { ...list, known };
}

export function withRead(list: Readonly<ListState>, read: Readonly<Item>): ListState {
  const current = list.known.find((item) => item.id === read.id);

  if (current === undefined) return list;
  const status = { ...read, readingProgress: current.readingProgress };
  return sameItem(current, status)
    ? list
    : withItem(list, current, { ...current, ...status }, true);
}

export function withReadingProgress(
  list: Readonly<ListState>,
  id: number,
  readingProgress: ReadingProgress | null,
): ListState {
  const current = list.known.find((item) => item.id === id);

  if (current === undefined || current.readingProgress === readingProgress) return list;

  return withItem(list, current, { ...current, readingProgress }, false);
}

function sameItem(left: Readonly<Item>, right: Readonly<Item>): boolean {
  return JSON.stringify(left) === JSON.stringify({ ...left, ...right });
}

export function needsReload(list: Readonly<ListState>, read: Readonly<Item>): boolean {
  const was = list.known.find((item) => item.id === read.id);
  return (
    was === undefined ||
    !sameItem(was, { ...read, wait: was.wait, readingProgress: was.readingProgress })
  );
}

export function continues(list: Readonly<ListState>, query: string, cursor: string): list is Ready {
  return readFor(list, query) && list.next === cursor;
}

export function withMore(
  list: Readonly<ListState>,
  query: string,
  cursor: string,
  more: More,
): ListState {
  return continues(list, query, cursor) ? { ...list, more } : list;
}

export function processingIds(list: Readonly<ListState>): string {
  return list.known
    .filter((item) => item.status === "processing")
    .map((item) => item.id)
    .join(",");
}

export function countsOf(list: Readonly<ListState>): FilterCounts | null {
  return list.status === "loading" ? null : list.counts;
}

export function failedList(current: ListState, query: string): ListState {
  if (readFor(current, query)) return { ...current, more: "reload-failed" };

  return { status: "failed", known: current.known, counts: countsOf(current) };
}
