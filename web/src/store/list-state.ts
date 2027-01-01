import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isEmptyResult, isFiltered, queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import type { More } from "../base/list-paging.ts";
import type { Hidden } from "./deletions.ts";
import type { ListHead, ListPage } from "./queries.ts";

type Known = Readonly<{ known: ReadonlyArray<Item> }>;

export type Ready = Known &
  ListHead & {
    readonly status: "ready";
    readonly items: ReadonlyArray<Item>;
    readonly undrawn: ReadonlyArray<number>;
    readonly next: string | null;
    readonly more: More | "reload-failed";
  };

export type ListState =
  | (Known & { readonly status: "loading" })
  | (Known & { readonly status: "failed"; readonly counts: FilterCounts | null })
  | Ready;

export function rowsOf(
  pages: ReadonlyArray<Pick<ListPage, "items">>,
  known: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  const copies = new Map(known.map((item) => [item.id, item]));
  const rows = pages
    .flatMap(({ items }) => items)
    .map((item): [number, Item] => {
      const copy = copies.get(item.id) ?? item;

      return [item.id, item.match === copy.match ? copy : { ...copy, match: item.match }];
    });

  return [...new Map(rows).values()];
}

export function readFor(list: Readonly<ListState>, query: string): list is Ready {
  return list.status === "ready" && queryOf(list.filters) === query;
}

export function answeredFilters(list: Readonly<ListState>, asked: Readonly<ListQuery>): ListQuery {
  return list.status === "ready" ? list.filters : asked;
}

export function drawnRows({
  items,
  undrawn,
}: Readonly<Pick<Ready, "items" | "undrawn">>): ReadonlyArray<Item> {
  if (undrawn.length === 0) return items;

  const hidden = new Set(undrawn);

  return items.filter(({ id }) => !hidden.has(id));
}

export function openRows(list: Ready): ReadonlyArray<Item> {
  return drawnRows(list).filter(({ id }) => knownRow(list, id) !== undefined);
}

export function withoutHidden(list: ListState, hiding: Hidden): ListState {
  const shows = ({ id }: Readonly<Item>): boolean => !hiding.has(id);
  const drawn = (item: Readonly<Item>): boolean => shows(item) || hiding.get(item.id) === "waiting";

  if (list.known.every(shows)) return list;

  const known = list.known.filter(shows);

  if (list.status !== "ready") return { ...list, known };

  const hidden = list.items.filter((item) => !drawn(item));
  const { total } = list.counts;

  return total > 0 && hidden.length >= total && !isFiltered(list.filters)
    ? { ...list, known, undrawn: hidden.map(({ id }) => id) }
    : { ...list, known, items: hidden.length === 0 ? list.items : list.items.filter(drawn) };
}

export function hasRows(list: Readonly<ListState>): boolean {
  return list.status !== "ready" || !isEmptyResult(list.items.length, list.next);
}

export function knownRow({ known }: Known, id: number): Item | undefined {
  return known.find((item) => item.id === id);
}

export function countsOf(list: Readonly<ListState>): FilterCounts | null {
  return list.status === "loading" ? null : list.counts;
}
