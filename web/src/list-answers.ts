import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { continues, failedList, withCounts } from "./list-state.ts";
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
  before: ReadonlyArray<Item>,
  now: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  if (before === now) return items;

  const prior = new Map(before.map((item) => [item.id, item]));
  const changed = new Map(now.map((item) => [item.id, item]));
  return items.map((item) => {
    const latest = changed.get(item.id);
    if (!latest || latest === prior.get(item.id)) return item;
    const start = prior.get(item.id);
    const readingProgress =
      latest.readingProgress === start?.readingProgress
        ? item.readingProgress
        : latest.readingProgress;

    if (item.status === "processing" && latest.status !== start?.status) {
      return { ...latest, readingProgress };
    }

    return {
      ...item,
      readingProgress,
      wait: item.status === "processing" && latest.wait !== start?.wait ? latest.wait : item.wait,
    };
  });
}

export function loaded(
  current: Readonly<ListState>,
  answer: Readonly<Answer>,
  before = current.known,
): ListState {
  const items = updatedDuringRead(answer.items, before, current.known);

  return {
    status: "ready",
    known: merged(current.known, items),
    items,
    counts: answer.counts,
    loadedAt: Date.now(),
    filters: answer.filters,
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
