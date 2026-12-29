import type { RefObject } from "react";

import type { ItemList, ItemPage } from "../../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { ListQuery } from "../base/filters.ts";
import { precedes, reaches } from "../base/list-paging.ts";
import { fetchItems, fetchItemsAfter } from "./api.ts";
import { readFor } from "./list-state.ts";
import type { ListState, Stale } from "./list-state.ts";

export interface Refresh {
  readonly stale: Stale;
  readonly signal: AbortSignal;
  readonly latest: Readonly<RefObject<ListState>>;
  again: Stale | null;
}

function edgeOf(list: Readonly<ListState>, asked: string): Item | undefined {
  return readFor(list, asked) ? list.items.at(-1) : undefined;
}

async function readItems(
  filters: Readonly<ListQuery>,
  asked: string,
  refresh: Readonly<Refresh>,
): Promise<ItemList> {
  const { signal, latest } = refresh;
  const first = await fetchItems(filters, signal);
  const covers = (page: Readonly<ItemPage>) =>
    signal.aborted ||
    refresh.again !== null ||
    reaches(
      (left, right) => precedes(filters.sort, left, right),
      page,
      edgeOf(latest.current, asked),
    );

  const rows = new Map(first.items.map((item) => [item.id, item]));

  const lastFrom = async (page: Readonly<ItemPage>): Promise<Readonly<ItemPage>> => {
    if (page.next === null || covers(page)) return page;

    const added = await fetchItemsAfter(filters, page.next, signal);

    for (const item of added.items) {
      rows.delete(item.id);
      rows.set(item.id, item);
    }

    return lastFrom(added);
  };

  const last = await lastFrom(first);

  return { ...first, items: [...rows.values()], next: last.next };
}

export function readFresh(
  filters: Readonly<ListQuery>,
  asked: string,
  refresh: Readonly<Refresh>,
): Promise<ItemList> {
  return refresh.stale === "pages"
    ? readItems(filters, asked, refresh)
    : fetchItems(filters, refresh.signal);
}
