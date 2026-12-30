import type { ItemList, ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { continues, failedList, newerCopy, withCounts } from "./list-state.ts";
import type { ListState, Stale } from "./list-state.ts";

export type Answer = ItemList & { readonly filters: ListQuery };

function merged(known: ReadonlyArray<Item>, incoming: ReadonlyArray<Item>): ReadonlyArray<Item> {
  if (known.length === 0) return incoming;
  if (incoming.length === 0) return known;

  if (known.length === incoming.length && known.every((item, i) => item.id === incoming[i]?.id)) {
    return incoming;
  }

  const updates = new Map(incoming.map((item) => [item.id, item]));
  const retained = known.map((item) => {
    const replacement = updates.get(item.id);
    updates.delete(item.id);
    return replacement ?? item;
  });

  return updates.size === 0 ? retained : [...updates.values(), ...retained];
}

function updatedDuringRead(
  items: ReadonlyArray<Item>,
  known: ReadonlyArray<Item>,
  now: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  const before = new Map(known.map((item) => [item.id, item]));
  const held = new Map(now.map((item) => [item.id, item]));

  return items.map((item) => {
    const last = held.get(item.id);

    if (last === undefined) return item;

    const latest = { ...last, match: item.match };
    const row = newerCopy(latest, item);

    if (item.revision !== latest.revision) return row;

    const start = before.get(item.id);

    if (last !== start && item.status === "processing" && latest.status !== start?.status) {
      return newerCopy(item, latest);
    }

    return {
      ...row,
      wait: item.status === "processing" && latest.wait !== start?.wait ? latest.wait : item.wait,
    };
  });
}

export function loaded(
  current: Readonly<ListState>,
  answer: Readonly<Answer>,
  before: ReadonlyArray<Item>,
): ListState {
  const items = updatedDuringRead(answer.items, before, current.known);

  return {
    status: "ready",
    known: merged(current.known, items),
    items,
    undrawn: [],
    counts: answer.counts,
    loadedAt: Date.now(),
    filters: answer.filters,
    search: answer.search ?? null,
    next: answer.next,
    more: "idle",
  };
}

interface Taken {
  readonly stale: Stale;
  readonly answer: ItemList | null;
  readonly filters: ListQuery;
  readonly before: ReadonlyArray<Item>;
}

export function taken(
  current: Readonly<ListState>,
  { stale, answer, filters, before }: Readonly<Taken>,
): ListState {
  const asked = queryOf(filters);

  if (stale === "counts") {
    return answer === null ? current : withCounts(current, asked, answer.counts);
  }

  return answer === null
    ? failedList(current, asked)
    : loaded(current, { ...answer, filters }, before);
}

export function appended(
  list: Readonly<ListState>,
  page: Readonly<ItemPage>,
  position: Readonly<{ query: string; cursor: string }>,
  before: ReadonlyArray<Item>,
): ListState {
  if (!continues(list, position.query, position.cursor)) return list;

  const have = new Set(list.items.map((item) => item.id));

  const fresh = updatedDuringRead(
    page.items.filter((item) => !have.has(item.id)),
    before,
    list.known,
  );

  return {
    ...list,
    known: merged(list.known, fresh.toReversed()),
    items: [...list.items, ...fresh],
    next: page.next,
    more: "idle",
  };
}
