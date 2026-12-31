import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type { HighlightsPage } from "../../../src/core/contract/highlights-page-wire.ts";
import { usePaged } from "../base/list-paging.ts";
import type { More } from "../base/list-paging.ts";
import { HIGHLIGHTS } from "../store/queries.ts";

export type Ready = HighlightsPage & {
  readonly status: "ready";
  readonly more: More;
};

type State = { readonly status: "loading" } | { readonly status: "failed" } | Ready;

export function useHighlightsPage() {
  const { pages, next, more, loadMore, retry } = usePaged(useInfiniteQuery(HIGHLIGHTS), HIGHLIGHTS);

  const state = useMemo((): State => {
    const failed = more === "reload-failed";

    if (pages.length === 0) return { status: failed ? "failed" : "loading" };

    return {
      status: "ready",
      entries: pages.flatMap(({ entries }) => entries),
      next,
      more: failed ? "failed" : more,
    };
  }, [more, next, pages]);

  return { state, retry, loadMore };
}
