import { useCallback } from "react";
import type { RefObject } from "react";

import { queryOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { useLatest } from "../base/use-latest.ts";
import { fetchItemsAfter } from "./api.ts";
import { appended, sinceNow } from "./list-answers.ts";
import { continues, withMore } from "./list-state.ts";
import type { ListState, Wiring } from "./list-state.ts";

interface MoreWiring extends Wiring {
  readonly latest: Readonly<RefObject<ListState>>;
  readonly filtersNow: Readonly<RefObject<ListQuery>>;
}

async function readNext(
  { setList, ticket, latest, writes }: Readonly<MoreWiring>,
  asked: Readonly<ListQuery>,
  query: string,
  cursor: string,
): Promise<void> {
  setList((now) => withMore(now, query, cursor, "loading"));
  const signal = ticket.current();
  const since = sinceNow(latest.current, writes);
  const page = await fetchItemsAfter(asked, cursor, signal).catch(() => null);

  if (signal.aborted) return;

  if (page === null) {
    setList((now) => withMore(now, query, cursor, "failed"));

    return;
  }

  setList((now) => appended(now, page, { query, cursor }, since));
}

function startNext(paging: Readonly<MoreWiring>): boolean {
  const { latest, filtersNow } = paging;
  const current = latest.current;
  const asked = filtersNow.current;
  const query = queryOf(asked);
  const cursor = current.status === "ready" ? current.next : null;

  if (cursor === null || !continues(current, query, cursor)) return false;

  if (current.more === "loading") return false;

  void readNext(paging, asked, query, cursor);

  return true;
}

export function useMore(
  { setList, ticket, writes }: Readonly<Wiring>,
  filters: Readonly<ListQuery>,
  latest: Readonly<RefObject<ListState>>,
) {
  const filtersNow = useLatest(filters);

  return useCallback(
    () => startNext({ setList, ticket, writes, latest, filtersNow }),
    [filtersNow, latest, setList, ticket, writes],
  );
}
