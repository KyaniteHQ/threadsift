import { useCallback, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";

import { Skeleton } from "./ListParts.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { PageFrame } from "./PageFrame.tsx";
import type { PagedPage } from "./read-through.ts";
import { RetryNotice } from "./RetryRegions.tsx";
import { useFocusNewRows } from "./use-focus-new-rows.ts";
import type { Paged, PagedReady } from "./use-paged-read.ts";

interface ListText {
  readonly title: string;
  readonly loading: string;
  readonly loadFailed: string;
  readonly loadMoreFailed: string;
  readonly sort: string;
}

interface Source<Page extends PagedPage> {
  readonly state: Paged<Page>;
  readonly retry: () => Promise<void>;
  readonly loadMore: () => boolean;
}

export function ListPage<Page extends PagedPage>({
  source,
  text,
  notice = null,
  children,
}: Readonly<{
  source: Source<Page>;
  text: ListText;
  notice?: string | null;
  children: (ready: PagedReady<Page>) => ReactNode;
}>) {
  const { state, retry } = source;
  const loading = state.status === "loading";

  const retryLoad = useCallback(() => {
    void retry();
  }, [retry]);

  return (
    <PageFrame title={text.title} ready={!loading}>
      <main className="pg-col rl-col" aria-busy={loading}>
        {notice === null ? null : <p className="rd-note">{notice}</p>}
        <RetryNotice failed={state.status === "failed"} text={text.loadFailed} action={retryLoad} />
        {loading ? <Skeleton label={text.loading} row="rl-row" title="rl-title" /> : null}
        {state.status === "ready" ? children(state) : null}
      </main>
    </PageFrame>
  );
}

export function ListRows({
  ready,
  loadMore,
  text,
  count,
  head,
  focus,
  row = ".rl-list > *",
  children,
}: Readonly<{
  ready: PagedReady<PagedPage>;
  loadMore: Source<PagedPage>["loadMore"];
  text: ListText;
  count: number;
  head: string;
  focus: string;
  row?: string;
  children: ReactNode;
}>) {
  const list = useRef<HTMLElement>(null);
  const expectFocus = useFocusNewRows(list, { count, more: ready.more }, { link: focus, row });

  const more = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      if (loadMore()) expectFocus(event.detail === 0 ? count : null);
    },
    [expectFocus, count, loadMore],
  );

  return (
    <section className="rl-items" ref={list}>
      <header className="list-head">
        <h2 className="results" tabIndex={-1}>
          {head}
        </h2>
        <p className="label">{text.sort}</p>
      </header>
      {children}
      {ready.next === null ? null : (
        <LoadMore
          more={ready.more}
          failedText={text.loadMoreFailed}
          disabled={ready.more === "loading" || ready.rereading}
          loadMore={more}
        />
      )}
    </section>
  );
}
