import { useState } from "react";

import type { LogEntry, LogPage as LogRead } from "../../../src/core/contract/log-contract.ts";
import { isEmptyResult } from "../base/filters.ts";
import { daysOf, localDate } from "../base/log-date.ts";
import { LOG_PAGE, logEmptyLine } from "../base/log-text.ts";
import { dayLabel } from "../base/saved-label.ts";
import { Ghosts } from "../frame/Ghosts.tsx";
import { PageFrame } from "../frame/PageFrame.tsx";
import { PageNotLoaded } from "../frame/Unreachable.tsx";
import { EmptyState } from "../kit/EmptyState.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import type { PagedReady } from "../kit/use-paged-read.ts";
import { useShownRows } from "../store/use-hidden.ts";
import { LogRow, ROW_FOCUS } from "./LogRow.tsx";
import { useLogPage } from "./use-log-page.ts";

function Days({ entries }: Readonly<{ entries: ReadonlyArray<LogEntry> }>) {
  const [now] = useState(Date.now);

  return daysOf(entries).map(([date, rows]) => (
    <section key={date} className="lg-day">
      <h2>{dayLabel(rows[0]?.at ?? now, now)}</h2>
      <ul role="list">
        {rows.map((entry) => (
          <LogRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  ));
}

const itemOf = (entry: Readonly<LogEntry>) => ("item" in entry ? [entry.item.id] : []);

function LogList({
  state,
  loadMore,
}: Readonly<{ state: PagedReady<LogRead>; loadMore: () => boolean }>) {
  const entries = useShownRows(state.entries, itemOf);

  const { list, more } = useLoadMoreFocus<HTMLDivElement>(loadMore, {
    count: entries.length,
    more: state.more,
    row: ".lg-row",
    link: ROW_FOCUS,
  });

  if (isEmptyResult(entries.length, state.next)) {
    return (
      <EmptyState
        heading={LOG_PAGE.emptyHeading}
        line={logEmptyLine(localDate(state.startedAt))}
        link="library"
      />
    );
  }

  return (
    <div ref={list}>
      <Days entries={entries} />
      {state.next === null ? null : (
        <LoadMore
          more={state.more}
          failedText={LOG_PAGE.loadMoreFailed}
          disabled={state.more === "loading"}
          loadMore={more}
        />
      )}
    </div>
  );
}

export function LogPage() {
  const { state, retry, loadMore } = useLogPage();

  if (state.status === "failed") return <PageNotLoaded retry={retry} />;

  const loading = state.status === "loading";

  return (
    <PageFrame title={LOG_PAGE.title} ready={!loading}>
      <main className="pg-col" data-rows="days" aria-busy={loading}>
        {loading ? (
          <Ghosts label={LOG_PAGE.loading} />
        ) : (
          <LogList state={state} loadMore={loadMore} />
        )}
      </main>
    </PageFrame>
  );
}
