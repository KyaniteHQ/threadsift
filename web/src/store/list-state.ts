import type { Dispatch, SetStateAction } from "react";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import { fitsView } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isEmptyResult, isFiltered, queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { precedes } from "../base/list-paging.ts";
import type { More } from "../base/list-paging.ts";
import type { Ticket } from "../base/use-ticket.ts";
import type { ItemWrites, Origin } from "./item-writes.ts";
import { countedWith } from "./list-counts.ts";

export type ListState =
  | { readonly status: "loading"; readonly known: ReadonlyArray<Item> }
  | {
      readonly status: "failed";
      readonly known: ReadonlyArray<Item>;
      readonly counts: FilterCounts | null;
    }
  | {
      readonly status: "ready";
      readonly known: ReadonlyArray<Item>;
      readonly items: ReadonlyArray<Item>;
      readonly still: ReadonlyArray<number>;
      readonly undrawn: ReadonlyArray<number>;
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
  readonly writes: ItemWrites;
}

export function readFor(list: Readonly<ListState>, query: string): list is Ready {
  return list.status === "ready" && queryOf(list.filters) === query;
}

export function answeredFilters(list: Readonly<ListState>, asked: Readonly<ListQuery>): ListQuery {
  return list.status === "ready" ? list.filters : asked;
}

type Rows = Readonly<Pick<Ready, "items" | "still" | "undrawn" | "filters">>;

export function fittingRows({ items, still, filters }: Rows): ReadonlyArray<Item> {
  if (filters.view === "all") return items;

  const standing = new Set(still);

  return items.filter((item) => standing.has(item.id) || fitsView(filters.view, item));
}

export function drawnRows(list: Rows): ReadonlyArray<Item> {
  const rows = fittingRows(list);

  if (list.undrawn.length === 0) return rows;

  const undrawn = new Set(list.undrawn);

  return rows.filter(({ id }) => !undrawn.has(id));
}

export function withoutHidden(list: ListState, isHidden: (id: number) => boolean): ListState {
  const shows = ({ id }: Readonly<Item>): boolean => !isHidden(id);

  if (list.known.every(shows)) return list;

  const known = list.known.filter(shows);

  if (list.status !== "ready") return { ...list, known };

  const hidden = list.items.filter((item) => !shows(item));
  const { total } = list.counts;

  return total > 0 && hidden.length >= total && !isFiltered(list.filters)
    ? { ...list, known, undrawn: hidden.map(({ id }) => id) }
    : { ...list, known, items: hidden.length === 0 ? list.items : list.items.filter(shows) };
}

export function standingStill(list: Readonly<ListState>, id: number): ListState {
  return list.status === "ready" && !list.still.includes(id)
    ? { ...list, still: [...list.still, id] }
    : list;
}

export function isPaging(list: Readonly<ListState>): boolean {
  return list.status === "ready" && list.more === "loading";
}

export function joinsUnloaded(
  list: Readonly<ListState>,
  before: Readonly<Item>,
  after: Readonly<Item>,
): boolean {
  if (list.status !== "ready" || list.items.some(({ id }) => id === after.id)) return false;

  const { view } = list.filters;

  return !fitsView(view, before) && fitsView(view, after);
}

export function hasRows(list: Readonly<ListState>): boolean {
  return list.status !== "ready" || !isEmptyResult(fittingRows(list).length, list.next);
}

export function knownRow({ known }: Readonly<ListState>, id: number): Item | undefined {
  return known.find((item) => item.id === id);
}

function replaced(items: ReadonlyArray<Item>, item: Readonly<Item>): ReadonlyArray<Item> {
  const at = items.findIndex((row) => row.id === item.id);
  return at < 0 ? items : items.with(at, item);
}

function placed(list: Readonly<Ready>, item: Readonly<Item>): ReadonlyArray<Item> {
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
  item: Readonly<Item>,
  place: boolean,
): ListState {
  const known = before === undefined ? [item, ...list.known] : replaced(list.known, item);

  if (list.status !== "ready") return { ...list, known };

  const insert = place && !isFiltered(list.filters) && fitsView(list.filters.view, item);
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
  return withItem(
    list,
    knownRow(list, item.id),
    item,
    saved === "new" && list.status === "ready" && list.filters.sort === "saved-newest",
  );
}

export function newerCopy(held: Readonly<Item>, copy: Readonly<Item>, origin: Origin): Item {
  if (copy.revision !== held.revision) return copy.revision > held.revision ? copy : held;

  return origin === "outdated-read"
    ? { ...copy, readingProgress: held.readingProgress, readToEnd: held.readToEnd }
    : copy;
}

export function withCopy(
  list: Readonly<ListState>,
  copy: Readonly<Item>,
  origin: Origin,
): ListState {
  const held = knownRow(list, copy.id);

  if (held === undefined) return list;

  const row = newerCopy(held, copy, origin);

  return sameItem(held, row) ? list : withItem(list, held, row, origin !== "write");
}

function sameItem(left: Readonly<Item>, right: Readonly<Item>): boolean {
  return JSON.stringify(left) === JSON.stringify({ ...left, ...right });
}

export type Stale = "pages" | "counts";

export type Change = Stale | "row";

export interface Reads {
  readonly more: () => boolean;
  readonly reload: () => void;
  readonly refresh: (change: Change) => void;
  readonly restated: (before: Item, after: Item) => void;
  readonly ticket: Ticket;
  readonly writes: ItemWrites;
}

export function staleAfter(list: Readonly<ListState>, read: Readonly<Item>): Change | null {
  const was = knownRow(list, read.id);

  if (was === undefined) return "pages";

  const { wait, revision, readingProgress, readToEnd } = was;

  if (sameItem(was, { ...read, wait, revision, readingProgress, readToEnd })) return null;

  if (list.status !== "ready" || isFiltered(list.filters)) return "pages";

  const { sort } = list.filters;

  if (precedes(sort, was, read) || precedes(sort, read, was)) return "pages";

  return was.digestTopicKey === read.digestTopicKey &&
    was.source === read.source &&
    JSON.stringify(was.tags) === JSON.stringify(read.tags)
    ? "row"
    : "counts";
}

export function staleDuring(reading: Stale, again: Stale | null, change: Change): Stale | null {
  if (reading === "pages" || again === "pages" || change === "pages") return "pages";

  return change === "row" ? again : "counts";
}

export function withCounts(
  list: Readonly<ListState>,
  query: string,
  counts: Readonly<FilterCounts>,
): ListState {
  return readFor(list, query) ? { ...list, counts } : list;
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
