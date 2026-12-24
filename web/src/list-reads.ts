import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { readingStateOf } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import type { ItemWrites } from "./item-writes.ts";
import { useLibraryStore } from "./library-store.ts";
import { sinceNow, taken } from "./list-answers.ts";
import { readFresh } from "./list-fetch.ts";
import type { Refresh } from "./list-fetch.ts";
import { useMore } from "./list-more.ts";
import { isPaging, joinsUnloaded, staleDuring } from "./list-state.ts";
import type { Change, ListState, SetList, Stale, Wiring } from "./list-state.ts";
import { useLatest } from "./use-latest.ts";
import { useTicket } from "./use-ticket.ts";
import type { Ticket } from "./use-ticket.ts";

export interface Reads {
  readonly more: () => void;
  readonly reload: () => void;
  readonly refresh: (change: Change) => void;
  readonly restated: (before: Item, after: Item) => void;
  readonly ticket: Ticket;
  readonly writes: ItemWrites;
}

interface Reading {
  readonly refresh: (change: Change, invalidate?: boolean) => void;
  readonly restated: (before: Item, after: Item) => void;
  readonly uncovered: () => void;
}

function startReading(
  filters: Readonly<ListQuery>,
  { setList, ticket, writes }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
  covered: Readonly<RefObject<boolean>>,
): Reading {
  const asked = queryOf(filters);
  let active: Refresh | null = null;
  let owed = false;

  const read = async (stale: Stale): Promise<void> => {
    const signal = stale === "pages" ? ticket.take() : ticket.current();
    const refresh: Refresh = { stale, signal, latest, again: null };
    active = refresh;
    if (stale === "pages") owed = false;
    const since = sinceNow(latest.current, writes);
    const answer = await readFresh(filters, asked, refresh).catch(() => null);

    if (signal.aborted) return;
    active = null;
    if (refresh.again === null) {
      setList((current) => taken(current, { stale, answer, filters, since }));
    } else {
      void read(refresh.again);
    }
  };

  return {
    refresh: (change, invalidate = true) => {
      if (active === null && change !== "row") void read(change);
      else if (active !== null && invalidate) {
        active.again = staleDuring(active.stale, active.again, change);
      }
    },
    restated: (before, after) => {
      const running = active !== null || isPaging(latest.current);

      if (!running && !joinsUnloaded(latest.current, before, after)) return;

      if (running || !covered.current) void read("pages");
      else owed = true;
    },
    uncovered: () => {
      if (owed) void read("pages");
    },
  };
}

function useListRead(
  filters: Readonly<ListQuery>,
  { setList, ticket, writes }: Readonly<Wiring>,
  latest: Readonly<RefObject<ListState>>,
  covered: boolean,
): Readonly<RefObject<Reading | null>> {
  const reading = useRef<Reading | null>(null);
  const coveredNow = useLatest(covered);

  useEffect(() => {
    const started = startReading(filters, { setList, ticket, writes }, latest, coveredNow);
    let hidden = document.hidden;
    const visible = () => {
      if (!document.hidden) started.refresh("pages", hidden);
      hidden = document.hidden;
    };

    reading.current = started;
    document.addEventListener("visibilitychange", visible);
    started.refresh("pages");

    return () => {
      reading.current = null;
      document.removeEventListener("visibilitychange", visible);
    };
  }, [coveredNow, filters, latest, setList, ticket, writes]);

  useEffect(() => {
    if (!covered) reading.current?.uncovered();
  }, [covered]);

  return reading;
}

export function useReads(
  setList: SetList,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
  covered: boolean,
): Reads {
  const ticket = useTicket();
  const { writes, shelf } = useLibraryStore();
  const wiring = { setList, ticket, writes };
  const reading = useListRead(filters, wiring, latest, covered);
  const more = useMore(wiring, filters, latest);

  return useMemo(
    () => ({
      more,
      ticket,
      writes,
      reload: () => {
        shelf.read();
        reading.current?.refresh("pages");
      },
      refresh: (change) => reading.current?.refresh(change),
      restated: (before, after) => {
        if (readingStateOf(before) === readingStateOf(after)) return;

        shelf.read();
        reading.current?.restated(before, after);
      },
    }),
    [more, reading, shelf, ticket, writes],
  );
}
