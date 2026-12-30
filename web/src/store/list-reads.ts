import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { useTicket } from "../base/use-ticket.ts";
import { taken } from "./list-answers.ts";
import { readFresh } from "./list-fetch.ts";
import type { Refresh } from "./list-fetch.ts";
import { useMore } from "./list-more.ts";
import { staleDuring } from "./list-state.ts";
import type { Change, ListState, Reads, SetList, Stale, Wiring } from "./list-state.ts";

type Refreshing = (change: Change, invalidate?: boolean) => void;

function startReading(
  filters: Readonly<ListQuery>,
  { setList, ticket }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
): Refreshing {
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

  return (change, invalidate = true) => {
    if (active === null && change !== "row") void read(change);
    else if (active !== null && invalidate) {
      active.again = staleDuring(active.stale, active.again, change);
    }
  };
}

function useListRead(
  filters: Readonly<ListQuery>,
  { setList, ticket }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
): Readonly<RefObject<Refreshing | null>> {
  const refreshing = useRef<Refreshing | null>(null);

  useEffect(() => {
    const refresh = startReading(filters, { setList, ticket }, latest);
    let hidden = document.hidden;
    const visible = () => {
      if (!document.hidden) refresh("pages", hidden);
      hidden = document.hidden;
    };

    refreshing.current = refresh;
    document.addEventListener("visibilitychange", visible);
    refresh("pages");

    return () => {
      refreshing.current = null;
      document.removeEventListener("visibilitychange", visible);
    };
  }, [filters, latest, setList, ticket]);

  return refreshing;
}

export function useReads(
  setList: SetList,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
): Reads {
  const ticket = useTicket();
  const wiring = { setList, ticket };
  const refreshing = useListRead(filters, wiring, latest);
  const more = useMore(wiring, filters, latest);

  return useMemo(
    () => ({
      more,
      ticket,
      reload: () => refreshing.current?.("pages"),
      refresh: (change) => refreshing.current?.(change),
    }),
    [more, refreshing, ticket],
  );
}
