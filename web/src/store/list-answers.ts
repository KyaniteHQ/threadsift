import type { ItemList, ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import type { ItemWrites, Written } from "./item-writes.ts";
import { continues, failedList, newerCopy, withCounts } from "./list-state.ts";
import type { ListState, Stale } from "./list-state.ts";

export interface Since {
  readonly known: ReadonlyArray<Item>;
  readonly written: Written;
}

export function sinceNow({ known }: Readonly<ListState>, writes: ItemWrites): Since {
  return { known, written: writes.since() };
}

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
  since: Since,
  now: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  const before = new Map(since.known.map((item) => [item.id, item]));
  const held = new Map(now.map((item) => [item.id, item]));

  return items.map((item) => {
    const latest = held.get(item.id);

    if (latest === undefined) return item;

    const row = newerCopy(latest, item, since.written(item.id) ? "outdated-read" : "read");

    if (item.revision !== latest.revision) return row;

    const { readingProgress, readToEnd } = row;
    const start = before.get(item.id);

    if (latest !== start && item.status === "processing" && latest.status !== start?.status) {
      return { ...latest, readingProgress, readToEnd };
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
  since: Since,
): ListState {
  const items = updatedDuringRead(answer.items, since, current.known);

  return {
    status: "ready",
    known: merged(current.known, items),
    items,
    still: [],
    undrawn: [],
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
  readonly since: Since;
}

export function taken(
  current: Readonly<ListState>,
  { stale, answer, filters, since }: Readonly<Taken>,
): ListState {
  const asked = queryOf(filters);

  if (stale === "counts") {
    return answer === null ? current : withCounts(current, asked, answer.counts);
  }

  return answer === null
    ? failedList(current, asked)
    : loaded(current, { ...answer, filters }, since);
}

export function appended(
  list: Readonly<ListState>,
  page: Readonly<ItemPage>,
  position: Readonly<{ query: string; cursor: string }>,
  since: Since,
): ListState {
  if (!continues(list, position.query, position.cursor)) return list;

  const have = new Set(list.items.map((item) => item.id));

  const fresh = updatedDuringRead(
    page.items.filter((item) => !have.has(item.id)),
    since,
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
