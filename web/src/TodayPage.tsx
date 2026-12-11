import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import type { TodayItem } from "../../src/core/contract/today-contract.ts";
import { EmptyState } from "./EmptyState.tsx";
import { Skeleton } from "./ListBody.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { PageItemRow } from "./PageItemRow.tsx";
import { RetryNotice } from "./RetryRegions.tsx";
import { TODAY_PAGE, savedTodayLabel } from "./today-text.ts";
import { useTodayPage } from "./use-today-page.ts";
import type { TodayReady, TodayState } from "./use-today-page.ts";

function Section({
  heading,
  note,
  children,
}: Readonly<{ heading: string; note: string; children: ReactNode }>) {
  return (
    <section className="rl-items">
      <header className="list-head">
        <h2 className="results">{heading}</h2>
        <p className="label">{note}</p>
      </header>
      {children}
    </section>
  );
}

function OlderItem({ older, now }: Readonly<{ older: TodayItem | null; now: number }>) {
  if (older === null) {
    return <EmptyState heading={TODAY_PAGE.olderEmptyHeading} line={TODAY_PAGE.olderEmptyLine} />;
  }

  return (
    <Section heading={TODAY_PAGE.olderHeading} note={TODAY_PAGE.olderNote}>
      <ol role="list" className="rl-list">
        <PageItemRow item={older} now={now} />
      </ol>
    </Section>
  );
}

function SavedToday({
  state,
  now,
  loadMore,
}: Readonly<{ state: TodayReady; now: number; loadMore: () => void }>) {
  if (state.items.length === 0) {
    return (
      <EmptyState
        heading={TODAY_PAGE.savedEmptyHeading}
        line={TODAY_PAGE.savedEmptyLine}
        link="library"
      />
    );
  }

  return (
    <Section heading={savedTodayLabel(state.first.saved)} note={TODAY_PAGE.savedSince}>
      <ol role="list" className="rl-list">
        {state.items.map((item) => (
          <PageItemRow key={item.id} item={item} now={now} />
        ))}
      </ol>
      {state.next === null ? null : (
        <LoadMore
          more={state.more}
          failedText={TODAY_PAGE.loadMoreFailed}
          disabled={state.more === "loading"}
          loadMore={loadMore}
        />
      )}
    </Section>
  );
}

function Body({ state, loadMore }: Readonly<{ state: TodayState; loadMore: () => void }>) {
  const [now] = useState(Date.now);

  switch (state.status) {
    case "loading":
      return <Skeleton label={TODAY_PAGE.loading} row="rl-row" title="rl-title" />;
    case "failed":
      return null;
    case "ready":
      return (
        <>
          <OlderItem older={state.first.older} now={now} />
          <SavedToday state={state} now={now} loadMore={loadMore} />
        </>
      );
    default:
      return state satisfies never;
  }
}

export function TodayPage() {
  const { state, retry, loadMore } = useTodayPage();
  const loading = state.status === "loading";

  const retryLoad = useCallback(() => {
    void retry();
  }, [retry]);

  const more = useCallback(() => {
    loadMore();
  }, [loadMore]);

  return (
    <PageFrame title={TODAY_PAGE.title} ready={!loading}>
      <main className="pg-col rl-col" aria-busy={loading}>
        <RetryNotice
          failed={state.status === "failed"}
          text={TODAY_PAGE.loadFailed}
          action={retryLoad}
        />
        <Body state={state} loadMore={more} />
      </main>
    </PageFrame>
  );
}
