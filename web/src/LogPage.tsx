import { useState } from "react";

import type { LogEntry } from "../../src/core/contract/log-contract.ts";
import { EmptyState } from "./EmptyState.tsx";
import { ListPage, ListRows } from "./ListPage.tsx";
import { daysOf, localDate } from "./log-date.ts";
import { LOG_PAGE, logEmptyLine } from "./log-text.ts";
import { LogRow, ROW_FOCUS } from "./LogRow.tsx";
import { dayLabel } from "./saved-label.ts";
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

export function LogPage() {
  const source = useLogPage();
  const { loadMore } = source;

  return (
    <ListPage source={source} text={LOG_PAGE} rows="days">
      {(state) =>
        state.entries.length === 0 ? (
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
            count={state.entries.length}
            link={ROW_FOCUS}
            row=".lg-row"
          >
            <Days entries={state.entries} />
          </ListRows>
        )
      }
    </ListPage>
  );
}
