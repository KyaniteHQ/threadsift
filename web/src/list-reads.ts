import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { fetchItems, fetchItemsAfter } from "./api.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { taken } from "./list-answers.ts";
import { useMore } from "./list-more.ts";
import { precedes, reaches } from "./list-paging.ts";
import { readFor, staleDuring } from "./list-state.ts";
import type { Change, ListState, SetList, Stale, Wiring } from "./list-state.ts";
import { readThrough } from "./read-through.ts";
import { useTicket } from "./use-ticket.ts";
import type { Ticket } from "./use-ticket.ts";

export interface Reads {
  readonly more: () => void;
  readonly reload: () => void;
  readonly refresh: (change: Change) => void;
  readonly ticket: Ticket;
}

interface Refresh {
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
): Promise<ItemList | null> {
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
  if (first.next === null || covers(first)) return first;

  const rows = new Map(first.items.map((item) => [item.id, item]));
  const last = await readThrough<ItemPage, ItemPage>(first, {
    read: (cursor) => fetchItemsAfter(filters, cursor, signal),
    covers,
    joined: (_, page) => {
      for (const item of page.items) {
        rows.delete(item.id);
        rows.set(item.id, item);
      }
      return page;
    },
  });

  if (last === null) return null;
  return { ...first, items: [...rows.values()], next: last.next };
}

function readFresh(
  filters: Readonly<ListQuery>,
  asked: string,
  refresh: Readonly<Refresh>,
): Promise<ItemList | null> {
  return refresh.stale === "pages"
    ? readItems(filters, asked, refresh)
    : fetchItems(filters, refresh.signal);
}

function useListRead(
  filters: Readonly<ListQuery>,
  { setList, ticket }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
) {
  const request = useRef<((change: Change) => void) | null>(null);
  useEffect(() => {
    const asked = queryOf(filters);
    let active: Refresh | null = null;
    const read = async (stale: Stale): Promise<void> => {
      const signal = stale === "pages" ? ticket.take() : ticket.current();
      const refresh: Refresh = { stale, signal, latest, again: null };
      active = refresh;
      const before = latest.current.known;
      const answer = await readFresh(filters, asked, refresh).catch(() => null);

      if (signal.aborted) return;
      active = null;
      if (refresh.again === null) {
        setList((current) => taken(current, { stale, answer, filters, before }));
      } else {
        void read(refresh.again);
      }
    };

    const refreshList = (change: Change, invalidate: boolean) => {
      if (active === null && change !== "row") void read(change);
      else if (active !== null && invalidate) {
        active.again = staleDuring(active.stale, active.again, change);
      }
    };
    request.current = (change) => {
      refreshList(change, true);
    };
    let hidden = document.hidden;
    const visible = () => {
      if (!document.hidden) refreshList("pages", hidden);
      hidden = document.hidden;
    };

    document.addEventListener("visibilitychange", visible);
    void read("pages");
    return () => {
      request.current = null;
      document.removeEventListener("visibilitychange", visible);
    };
  }, [filters, latest, ticket, setList]);

  return useCallback((change: Change) => request.current?.(change), []);
}

export function useReads(
  setList: SetList,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
): Reads {
  const ticket = useTicket();
  const wiring = { setList, ticket };
  const refresh = useListRead(filters, wiring, latest);
  const reload = useCallback(() => {
    refresh("pages");
  }, [refresh]);
  const more = useMore(wiring, filters, latest);

  return useMemo(() => ({ more, reload, refresh, ticket }), [more, reload, refresh, ticket]);
}
