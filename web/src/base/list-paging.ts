import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { useLatest } from "./use-latest.ts";

export type More = "idle" | "loading" | "failed";

type Paged<Page> = UseInfiniteQueryResult<InfiniteData<Page>>;

interface Shown<Page> {
  readonly pages: ReadonlyArray<Page>;
  readonly more: More | "reload-failed";
}

const LOADING = { pages: [], more: "idle" } as const;
const FAILED = { pages: [], more: "reload-failed" } as const;

function moreOf<Page>(read: Readonly<Paged<Page>>, kept: Shown<Page>["more"]): Shown<Page>["more"] {
  if (read.isFetchingNextPage) return "loading";
  if (read.isFetchNextPageError) return "failed";
  if (!read.isError) return "idle";

  return read.isFetching ? kept : "reload-failed";
}

function shownNow<Page>(read: Readonly<Paged<Page>>, kept: Shown<Page>): Shown<Page> {
  if (read.data === undefined) return read.isError ? FAILED : kept;

  return { pages: read.data.pages, more: moreOf(read, kept.more) };
}

interface Wanted {
  readonly asked: object;
  readonly pages: number;
  readonly errors: number;
}

export function usePaged<Page extends Readonly<{ next: string | null }>>(
  read: Readonly<Paged<Page>>,
  asked: object,
) {
  const [kept, setKept] = useState<Shown<Page>>(LOADING);
  const shown = shownNow(read, kept);
  const { pages } = shown;
  const { errorUpdateCount: errors, fetchNextPage, hasNextPage, refetch } = read;
  const now: Wanted = { asked, pages: pages.length, errors };
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const waits =
    hasNextPage &&
    wanted?.asked === asked &&
    wanted.pages === now.pages &&
    wanted.errors === errors;

  const more = waits ? "loading" : shown.more;
  const canLoad = hasNextPage && more !== "loading";
  const latest = useLatest({ now, canLoad });
  const due = waits && !read.isFetching;

  if (pages !== kept.pages || shown.more !== kept.more) setKept(shown);

  useEffect(() => {
    if (due) void fetchNextPage({ cancelRefetch: false });
  }, [due, fetchNextPage]);

  const loadMore = useCallback(() => {
    if (latest.current.canLoad) setWanted(latest.current.now);

    return latest.current.canLoad;
  }, [latest]);

  const retry = useCallback(() => {
    void refetch();
    setKept(LOADING);
  }, [refetch]);

  return {
    pages,
    more,
    next: pages.at(-1)?.next ?? null,
    canLoad,
    loadMore,
    retry,
  } as const;
}
