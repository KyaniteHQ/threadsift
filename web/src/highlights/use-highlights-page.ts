import { useCallback, useEffect, useState } from "react";

import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { Filters } from "../base/filters.ts";
import type { More } from "../base/list-paging.ts";
import { useLatest } from "../base/use-latest.ts";
import { useTicket } from "../base/use-ticket.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { fetchHighlights, fetchHighlightsAfter } from "../store/api.ts";

export type Ready = HighlightsList & {
  readonly status: "ready";
  readonly query: Filters;
  readonly more: More;
};

type State = { readonly status: "loading" } | { readonly status: "failed" } | Ready;

export type Shown = Exclude<State, { status: "failed" }>;

type Write = (state: State) => void;

const LOADING = { status: "loading" } as const;

const FAILED = { status: "failed" } as const;

async function readFirst(filters: Readonly<Filters>, ticket: Ticket, write: Write): Promise<void> {
  const signal = ticket.take();
  const page = await fetchHighlights(filters, signal).catch(() => null);

  if (signal.aborted) return;

  write(page === null ? FAILED : { ...page, status: "ready", query: filters, more: "idle" });
}

async function readNext(
  shown: Readonly<Ready>,
  cursor: string,
  ticket: Ticket,
  write: Write,
): Promise<void> {
  const signal = ticket.take();

  write({ ...shown, more: "loading" });

  const page = await fetchHighlightsAfter(shown.query, cursor, signal).catch(() => null);

  if (signal.aborted) return;

  write(
    page === null
      ? { ...shown, more: "failed" }
      : { ...shown, entries: [...shown.entries, ...page.entries], next: page.next, more: "idle" },
  );
}

export function canLoadMore(state: Readonly<Ready>, query: Readonly<Filters>): boolean {
  return state.query === query && state.next !== null && state.more !== "loading";
}

export function useHighlightsPage(filters: Readonly<Filters>) {
  const [state, setState] = useState<State>(LOADING);
  const latest = useLatest(state);
  const ticket = useTicket();

  useEffect(() => {
    void readFirst(filters, ticket, setState);
  }, [filters, ticket]);

  const retry = useCallback(() => {
    setState(LOADING);
    void readFirst(filters, ticket, setState);
  }, [filters, ticket]);

  const loadMore = useCallback((): boolean => {
    const now = latest.current;

    if (now.status !== "ready" || now.next === null || !canLoadMore(now, filters)) return false;

    void readNext(now, now.next, ticket, setState);

    return true;
  }, [filters, latest, ticket]);

  return { state, retry, loadMore };
}
