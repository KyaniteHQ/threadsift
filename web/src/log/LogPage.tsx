import { useState } from "react";

import type { LogEntry, LogPage as LogRead } from "../../../src/core/contract/log-contract.ts";
import { isEmptyResult } from "../base/filters.ts";
import { daysOf, localDate } from "../base/log-date.ts";
import { LOG_PAGE, logEmptyLine } from "../base/log-text.ts";
import { dayLabel } from "../base/saved-label.ts";
import { ListPage, ListRows } from "../frame/ListPage.tsx";
import { EmptyState } from "../kit/EmptyState.tsx";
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

  return isEmptyResult(entries.length, state.next) ? (
    <EmptyState
      heading={LOG_PAGE.emptyHeading}
      line={logEmptyLine(localDate(state.startedAt))}
      link="library"
    />
  ) : (
    <ListRows
      ready={state}
      loadMore={loadMore}
      text={LOG_PAGE}
      count={entries.length}
      link={ROW_FOCUS}
      row=".lg-row"
    >
      <Days entries={entries} />
    </ListRows>
  );
}

export function LogPage() {
  const source = useLogPage();

  return (
    <ListPage source={source} text={LOG_PAGE} rows="days">
      {(state) => <LogList state={state} loadMore={source.loadMore} />}
    </ListPage>
  );
}
