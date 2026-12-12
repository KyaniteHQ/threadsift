import type { LogEntry } from "../../src/core/contract/log-contract.ts";
import { EmptyState } from "./EmptyState.tsx";
import { ListPage, ListRows } from "./ListPage.tsx";
import { daysOf, localDate } from "./log-date.ts";
import { LOG_COLUMNS, LOG_PAGE, logEmptyLine, logSince } from "./log-text.ts";
import { LogRow } from "./LogRow.tsx";
import { useLogPage } from "./use-log-page.ts";

function LogTable({ rows }: Readonly<{ rows: ReadonlyArray<LogEntry> }>) {
  return (
    <table className="lg-table">
      <caption className="vh">{LOG_PAGE.title}</caption>
      <thead>
        <tr>
          <th scope="col" className="label">
            {LOG_COLUMNS.time}
          </th>
          <th scope="col" className="label">
            {LOG_COLUMNS.change}
          </th>
          <th scope="col" className="label">
            {LOG_COLUMNS.subject}
          </th>
          <th scope="col" className="label">
            {LOG_COLUMNS.details}
          </th>
        </tr>
      </thead>
      {daysOf(rows).map(([date, entries]) => (
        <tbody key={date}>
          <tr className="lg-day">
            <th scope="rowgroup" colSpan={4}>
              <h3>{date}</h3>
            </th>
          </tr>
          {entries.map((entry) => (
            <LogRow key={entry.id} entry={entry} />
          ))}
        </tbody>
      ))}
    </table>
  );
}

export function LogPage() {
  const source = useLogPage();
  const { state, loadMore } = source;

  return (
    <ListPage source={source} text={LOG_PAGE}>
      {state.status === "ready" &&
        (state.entries.length === 0 ? (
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
            head={logSince(localDate(state.startedAt))}
            focus=".lg-link, .lg-focus"
            row="tr.lg-row"
          >
            <LogTable rows={state.entries} />
          </ListRows>
        ))}
    </ListPage>
  );
}
