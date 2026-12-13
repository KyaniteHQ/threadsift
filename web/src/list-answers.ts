import { cursorAfter, formatCursor } from "../../src/core/contract/item-cursor.ts";
import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { precedes } from "./list-paging.ts";
import { continues, readFor } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

export interface Answer extends ItemList {
  readonly filters: ListQuery;
  readonly tail: Readonly<{ after: string; page: ItemPage }> | null;
}

type FirstPage = Pick<Answer, "items" | "next" | "filters">;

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

function deeperRows(
  list: Readonly<ListState>,
  first: Readonly<FirstPage>,
): ReadonlyArray<ListItem> {
  const edge = first.items.at(-1);

  if (first.next === null || edge === undefined || !readFor(list, queryOf(first.filters))) {
    return [];
  }

  const shown = new Set(first.items.map((item) => item.id));

  return list.items.filter((row) => !shown.has(row.id) && precedes(first.filters.sort, edge, row));
}

function cursorAfterRows(first: Readonly<FirstPage>, rows: ReadonlyArray<ListItem>): string | null {
  const last = rows.at(-1);

  return last === undefined ? null : formatCursor(cursorAfter(first.filters.sort, last));
}

export function endCursor(list: Readonly<ListState>, first: Readonly<FirstPage>): string | null {
  return list.status === "ready" && list.next === null
    ? cursorAfterRows(first, deeperRows(list, first))
    : null;
}

function endAfter(
  list: Readonly<ListState>,
  answer: Readonly<Answer>,
  deeper: ReadonlyArray<ListItem>,
): ItemPage {
  if (list.status === "ready" && list.next !== null) return { items: [], next: list.next };

  const { tail } = answer;

  if (tail === null || tail.after !== cursorAfterRows(answer, deeper)) {
    return { items: [], next: null };
  }

  const held = new Set([...answer.items, ...deeper].map((item) => item.id));

  return { items: tail.page.items.filter((item) => !held.has(item.id)), next: tail.page.next };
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
  const first = updatedDuringRead(answer.items, before, current.known);
  const deeper = deeperRows(current, answer);
  const end = deeper.length === 0 ? null : endAfter(current, answer, deeper);
  const added = end === null ? [] : updatedDuringRead(end.items, before, current.known);

  return {
    status: "ready",
    known: merged(current.known, [...first, ...added]),
    items: [...first, ...deeper, ...added],
    counts: answer.counts,
    loadedAt: Date.now(),
    filters: answer.filters,
    next: end === null ? answer.next : end.next,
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
