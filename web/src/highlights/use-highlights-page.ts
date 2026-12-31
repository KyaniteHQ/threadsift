import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { Filters } from "../base/filters.ts";
import { usePaged } from "../base/list-paging.ts";
import type { More } from "../base/list-paging.ts";
import { highlightsQuery } from "../store/queries.ts";
import { useHidden } from "../store/use-hidden.ts";
import { withoutHidden } from "./highlight-counts.ts";

export type Ready = HighlightsList & {
  readonly status: "ready";
  readonly query: Filters;
  readonly more: More;
  readonly canLoad: boolean;
};

type State = { readonly status: "loading" } | { readonly status: "failed" } | Ready;

export type Shown = Exclude<State, { status: "failed" }>;

export function useHighlightsPage(filters: Readonly<Filters>) {
  const read = useInfiniteQuery(highlightsQuery(filters));
  const { pages, next, more, canLoad, loadMore, retry } = usePaged(read, filters);
  const answered = read.data !== undefined;

  const state = useMemo((): State => {
    const head = pages[0]?.head ?? null;

    if (head === null) return { status: more === "reload-failed" ? "failed" : "loading" };

    return {
      status: "ready",
      entries: pages.flatMap(({ entries }) => entries),
      next,
      counts: head.counts,
      query: answered ? filters : head.query,
      more: more === "reload-failed" ? "failed" : more,
      canLoad,
    };
  }, [answered, canLoad, filters, more, next, pages]);

  const hidden = useHidden();
  const shown = useMemo(
    () => (state.status === "ready" ? withoutHidden(state, hidden) : state),
    [hidden, state],
  );

  return { state: shown, retry, loadMore };
}
