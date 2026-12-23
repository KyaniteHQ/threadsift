import { useCallback } from "react";
import type { ReactNode } from "react";

import { Ghosts } from "./Ghosts.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { PageFrame } from "./PageFrame.tsx";
import type { PagedPage } from "./read-through.ts";
import { PageNotLoaded } from "./Unreachable.tsx";
import { useLoadMoreFocus } from "./use-load-more-focus.ts";
import type { Paged, PagedReady } from "./use-paged-read.ts";

interface ListText {
  readonly title: string;
  readonly loading: string;
  readonly loadMoreFailed: string;
}

interface Source<Page extends PagedPage> {
  readonly state: Paged<Page>;
  readonly retry: () => Promise<void>;
  readonly loadMore: () => boolean;
}

export function ListPage<Page extends PagedPage>({
  source,
  text,
  help,
  rows,
  ghost: Ghost,
  children,
}: Readonly<{
  source: Source<Page>;
  text: ListText;
  help?: string | undefined;
  rows?: "days" | "proposals";
  ghost?: () => ReactNode;
  children: (ready: PagedReady<Page>) => ReactNode;
}>) {
  const { state, retry } = source;
  const loading = state.status === "loading";

  const retryLoad = useCallback(() => {
    void retry();
  }, [retry]);

  if (state.status === "failed") return <PageNotLoaded retry={retryLoad} />;

  return (
    <PageFrame title={text.title} ready={!loading} help={help}>
      <main className="pg-col" data-rows={rows} aria-busy={loading}>
        {state.status === "loading" ? (
          <Ghosts label={text.loading}>{Ghost === undefined ? null : <Ghost />}</Ghosts>
        ) : (
          children(state)
        )}
      </main>
    </PageFrame>
  );
}

export function ListRows({
  ready,
  loadMore,
  text,
  count,
  link = ".rl-open",
  row,
  children,
}: Readonly<{
  ready: PagedReady<PagedPage>;
  loadMore: Source<PagedPage>["loadMore"];
  text: ListText;
  count: number;
  link?: string;
  row: string;
  children: ReactNode;
}>) {
  const { list, more } = useLoadMoreFocus<HTMLDivElement>(loadMore, {
    count,
    more: ready.more,
    row,
    link,
  });

  return (
    <div ref={list}>
      {children}
      {ready.next === null ? null : (
        <LoadMore
          more={ready.more}
          failedText={text.loadMoreFailed}
          disabled={ready.more === "loading" || ready.rereading}
          loadMore={more}
        />
      )}
    </div>
  );
}
