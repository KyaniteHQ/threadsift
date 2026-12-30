import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { useCallback } from "react";

import { useLatest } from "./use-latest.ts";

export type More = "idle" | "loading" | "failed";

type Paged<Page> = UseInfiniteQueryResult<InfiniteData<Page, string | null>>;

const NO_PAGES: ReadonlyArray<never> = [];

function pagesOf<Page>({
  data,
  isPlaceholderData,
  errorUpdateCount,
}: Readonly<Paged<Page>>): ReadonlyArray<Page> {
  return isPlaceholderData && errorUpdateCount > 0 ? NO_PAGES : (data?.pages ?? NO_PAGES);
}

function moreOf<Page>(read: Readonly<Paged<Page>>): More | "reload-failed" {
  if (read.isFetchingNextPage) return "loading";
  if (read.isFetchNextPageError) return "failed";

  return read.isError ? "reload-failed" : "idle";
}

function canLoadNext<Page>(read: Readonly<Paged<Page>>): boolean {
  return read.hasNextPage && !read.isPlaceholderData && !read.isFetchingNextPage;
}

async function loadNext<Page>(read: Readonly<Paged<Page>>): Promise<void> {
  if (read.isFetching) await read.refetch({ cancelRefetch: false });

  await read.fetchNextPage({ cancelRefetch: false });
}

export function usePaged<Page extends Readonly<{ next: string | null }>>(
  read: Readonly<Paged<Page>>,
) {
  const latest = useLatest(read);
  const pages = pagesOf(read);

  const loadMore = useCallback(() => {
    const can = canLoadNext(latest.current);

    if (can) void loadNext(latest.current);

    return can;
  }, [latest]);

  return {
    pages,
    next: pages.at(-1)?.next ?? null,
    more: moreOf(read),
    canLoad: canLoadNext(read),
    loadMore,
  };
}
