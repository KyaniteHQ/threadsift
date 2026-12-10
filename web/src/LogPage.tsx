import type { LogEntry, LogPage as LogContent } from "../../src/core/contract/log-contract.ts";
import { ListPage } from "./ListPage.tsx";
import type { FrameProps, Listing } from "./ListPage.tsx";
import { daysOf, localDate } from "./log-date.ts";
import { LOG_COLUMNS, LOG_PAGE, logEmptyLine, logSince } from "./log-text.ts";
import { LogRow } from "./LogRow.tsx";
import { useLogPage } from "./use-log-page.ts";

const LISTING: Listing<LogContent, LogEntry> = {
  text: LOG_PAGE,
  focus: ".lg-link, .lg-focus",
  rowSelector: "tr.lg-row",
  head: ({ startedAt }) => logSince(localDate(startedAt)),
  emptyLine: ({ startedAt }) => logEmptyLine(localDate(startedAt)),
  emptyLink: () => "library",
  rows: ({ entries }) => entries,
};

function LogTable({ rows, listRef, draw }: Readonly<FrameProps<LogEntry>>) {
  return (
    <table ref={listRef} className="lg-table">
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
          {entries.map((entry) => draw(entry))}
        </tbody>
      ))}
    </table>
  );
}

function drawRow(entry: LogEntry) {
  return <LogRow key={entry.id} entry={entry} />;
}

export function LogPage() {
  const source = useLogPage();

  return <ListPage source={source} listing={LISTING} draw={drawRow} Frame={LogTable} />;
}
