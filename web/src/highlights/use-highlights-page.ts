import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { Filters } from "../base/filters.ts";
import { usePaged } from "../base/list-paging.ts";
import type { More } from "../base/list-paging.ts";
import { highlightsQuery } from "../store/queries.ts";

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
  const { pages, next, more, canLoad, loadMore } = usePaged(read);
  const { isError, isPlaceholderData, refetch } = read;

  const state = useMemo((): State => {
    const head = pages[0]?.head ?? null;

    if (head === null) return { status: isError ? "failed" : "loading" };

    return {
      status: "ready",
      entries: pages.flatMap(({ entries }) => entries),
      next,
      counts: head.counts,
      query: isPlaceholderData ? head.query : filters,
      more: more === "reload-failed" ? "failed" : more,
      canLoad,
    };
  }, [canLoad, filters, isError, isPlaceholderData, more, next, pages]);

  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  return { state, retry, loadMore };
}
