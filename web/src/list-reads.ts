import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { fetchItems, fetchItemsAfter } from "./api.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { loaded } from "./list-answers.ts";
import { useMore } from "./list-more.ts";
import { precedes, reaches } from "./list-paging.ts";
import { failedList, readFor } from "./list-state.ts";
import type { ListState, SetList, Wiring } from "./list-state.ts";
import { readThrough } from "./read-through.ts";
import { useTicket } from "./use-ticket.ts";
import type { Ticket } from "./use-ticket.ts";

export interface Reads {
  readonly more: () => void;
  readonly reload: () => void;
  readonly ticket: Ticket;
}

interface Refresh {
  readonly signal: AbortSignal;
  readonly latest: Readonly<RefObject<ListState>>;
  invalidated: boolean;
}

function edgeOf(list: Readonly<ListState>, asked: string): ListItem | undefined {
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
    refresh.invalidated ||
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

function useListRead(
  filters: Readonly<ListQuery>,
  { setList, ticket }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
) {
  const request = useRef<(() => void) | null>(null);
  useEffect(() => {
    const asked = queryOf(filters);
    let active: Refresh | null = null;
    const read = async (): Promise<void> => {
      const refresh: Refresh = { signal: ticket.take(), latest, invalidated: false };
      active = refresh;
      const before = latest.current.known;
      const answer = await readItems(filters, asked, refresh).catch(() => null);

      if (refresh.signal.aborted) return;
      active = null;
      if (refresh.invalidated) {
        void read();
      } else if (answer === null) {
        setList((current) => failedList(current, asked));
      } else {
        setList((current) => loaded(current, { ...answer, filters }, before));
      }
    };

    const refreshList = (invalidate: boolean) => {
      if (active === null) void read();
      else if (invalidate) active.invalidated = true;
    };
    request.current = () => {
      refreshList(true);
    };
    let hidden = document.hidden;
    const visible = () => {
      if (!document.hidden) refreshList(hidden);
      hidden = document.hidden;
    };

    document.addEventListener("visibilitychange", visible);
    void read();
    return () => {
      request.current = null;
      document.removeEventListener("visibilitychange", visible);
    };
  }, [filters, latest, ticket, setList]);

  return useCallback(() => request.current?.(), []);
}

export function useReads(
  setList: SetList,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
): Reads {
  const ticket = useTicket();
  const wiring = { setList, ticket };
  const reload = useListRead(filters, wiring, latest);
  const more = useMore(wiring, filters, latest);

  return useMemo(() => ({ more, reload, ticket }), [more, reload, ticket]);
}
