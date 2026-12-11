import { useCallback, useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

import type { ItemList, ItemPage } from "../../src/core/contract/item-route-wire.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { fetchItems, fetchItemsAfter } from "./api.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { useMore } from "./list-more.ts";
import { precedes, reaches } from "./list-paging.ts";
import { failedList, loaded, readFor } from "./list-state.ts";
import type { ListState, SetList, Wiring } from "./list-state.ts";
import { readThrough } from "./read-through.ts";
import { useTicket } from "./use-ticket.ts";
import type { Ticket } from "./use-ticket.ts";

export interface Reads {
  readonly more: () => void;
  readonly reload: () => void;
  readonly ticket: Ticket;
}

interface Reach {
  readonly edge: () => ListItem | undefined;
  readonly signal: AbortSignal;
}

function edgeOf(list: Readonly<ListState>, asked: string): ListItem | undefined {
  return readFor(list, asked) ? list.items.at(-1) : undefined;
}

function joined(shown: Readonly<ItemList>, added: Readonly<ItemPage>): ItemList {
  const later = new Set(added.items.map(({ id }) => id));

  return {
    ...shown,
    items: [...shown.items.filter(({ id }) => !later.has(id)), ...added.items],
    next: added.next,
  };
}

async function readItems(filters: Readonly<ListQuery>, reach: Readonly<Reach>) {
  return readThrough(await fetchItems(filters, reach.signal), {
    read: (cursor) => fetchItemsAfter(filters, cursor, reach.signal),
    joined,
    covers: (shown) =>
      reach.signal.aborted ||
      reaches((left, right) => precedes(filters.sort, left, right), shown, reach.edge()),
  });
}

function useListRead(
  query: Readonly<{ filters: ListQuery; generation: number }>,
  wiring: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
) {
  const { setList, ticket } = wiring;

  useEffect(() => {
    const signal = ticket.take();
    const asked = queryOf(query.filters);
    const reach = { edge: () => edgeOf(latest.current, asked), signal };

    const read = async (): Promise<void> => {
      const answer = await readItems(query.filters, reach).catch(() => null);

      if (signal.aborted) return;

      if (answer === null) {
        setList((current) => failedList(current, asked));
      } else {
        setList((current) => loaded(current, { ...answer, filters: query.filters }));
      }
    };

    void read();
  }, [latest, query, ticket, setList]);
}

export function useReads(
  setList: SetList,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
): Reads {
  const ticket = useTicket();
  const wiring = useMemo(() => ({ setList, ticket }), [setList, ticket]);
  const [generation, setGeneration] = useState(0);
  const query = useMemo(() => ({ filters, generation }), [filters, generation]);

  const reload = useCallback(() => {
    ticket.take();
    setGeneration((now) => now + 1);
  }, [ticket]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  useListRead(query, wiring, latest);
  const more = useMore(wiring, filters, latest);

  return useMemo(() => ({ more, reload, ticket }), [more, reload, ticket]);
}
