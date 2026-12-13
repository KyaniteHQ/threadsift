import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { fetchItems, fetchItemsAfter } from "./api.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { endCursor, loaded } from "./list-answers.ts";
import type { Answer } from "./list-answers.ts";
import { useMore } from "./list-more.ts";
import { failedList } from "./list-state.ts";
import type { ListState, SetList, Wiring } from "./list-state.ts";
import { useTicket } from "./use-ticket.ts";
import type { Ticket } from "./use-ticket.ts";

export interface Reads {
  readonly more: () => void;
  readonly reload: () => void;
  readonly ticket: Ticket;
}

interface Refresh {
  readonly signal: AbortSignal;
  invalidated: boolean;
}

async function readItems(
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
  signal: AbortSignal,
): Promise<Answer> {
  const first = { ...(await fetchItems(filters, signal)), filters };
  const after = endCursor(latest.current, first);

  return after === null
    ? { ...first, tail: null }
    : { ...first, tail: { after, page: await fetchItemsAfter(filters, after, signal) } };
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
      const refresh: Refresh = { signal: ticket.take(), invalidated: false };
      active = refresh;
      const before = latest.current.known;
      const answer = await readItems(filters, latest, refresh.signal).catch(() => null);

      if (refresh.signal.aborted) return;
      active = null;
      if (refresh.invalidated) {
        void read();
      } else if (answer === null) {
        setList((current) => failedList(current, asked));
      } else {
        setList((current) => loaded(current, answer, before));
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
