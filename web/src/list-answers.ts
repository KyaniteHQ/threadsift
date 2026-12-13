import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import type { ListQuery } from "./filters.ts";
import { continues } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

export type Answer = ItemList & { readonly filters: ListQuery };

function merged(
  known: ReadonlyArray<ListItem>,
  incoming: ReadonlyArray<ListItem>,
): ReadonlyArray<ListItem> {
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
  items: ReadonlyArray<ListItem>,
  before: ReadonlyArray<ListItem>,
  now: ReadonlyArray<ListItem>,
): ReadonlyArray<ListItem> {
  if (before === now) return items;

  const prior = new Map(before.map((item) => [item.id, item]));
  const changed = new Map(now.map((item) => [item.id, item]));
  return items.map((item) => {
    const latest = changed.get(item.id);
    if (!latest || latest === prior.get(item.id)) return item;
    const start = prior.get(item.id);
    return {
      ...item,
      readingProgress:
        latest.readingProgress === start?.readingProgress
          ? item.readingProgress
          : latest.readingProgress,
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

export function appended(
  list: Readonly<ListState>,
  page: Readonly<ItemPage>,
  position: Readonly<{ query: string; cursor: string }>,
  before: ReadonlyArray<ListItem>,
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
