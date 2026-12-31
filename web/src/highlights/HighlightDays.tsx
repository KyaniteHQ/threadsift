import { memo, useId, useMemo, useState } from "react";

import type { Entry } from "../../../src/core/contract/highlights-page-contract.ts";
import { NOT_FOUND, UNTITLED } from "../../../src/core/contract/reader-text.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { placePath } from "../base/place.ts";
import { dayLabel } from "../base/saved-label.ts";
import { ContentColumn } from "../frame/ContentColumn.tsx";
import { GRID_CLASS } from "../frame/layout-class.ts";
import { SourceMark } from "../frame/SourceMark.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { MarkedQuote } from "../kit/QuoteText.tsx";
import { NOTE_TEXT_CLASS } from "../kit/text-class.ts";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import { DAY_CLASS, DAY_GAP_CLASS, ENTRIES_CLASS } from "./day-class.ts";
import type { Ready } from "./use-highlights-page.ts";

function NoteLine({ text }: Readonly<{ text: string }>) {
  return (
    <p className={`mt-2 first:mt-0 ${NOTE_TEXT_CLASS}`} dir="auto">
      <span className="text-muted">{HIGHLIGHTS_PAGE.kindNote}</span> {text}
    </p>
  );
}

const DayEntry = memo(function DayEntry({ entry }: Readonly<{ entry: Entry }>) {
  const { id, kind, text, item } = entry;
  const note = kind === "note" ? text : entry.note;
  const place = kind === "note" ? ({ kind } as const) : ({ kind, id } as const);

  return (
    <li className="relative" data-entry>
      {kind === "note" ? null : (
        <blockquote className="font-read text-h3 leading-read wrap-anywhere" dir="auto">
          <MarkedQuote text={text} />
        </blockquote>
      )}
      {kind === "highlight" && !entry.found ? (
        <p className="mt-2 text-meta text-muted">{NOT_FOUND}</p>
      ) : null}
      {note === null ? null : <NoteLine text={note} />}
      <p className="mt-2 flex items-start gap-2 text-meta text-muted">
        <span className="mt-1 shrink-0">
          <SourceMark source={item.source} />
        </span>
        <InternalLink
          className="min-w-0 wrap-anywhere underline decoration-1 underline-offset-4 after:absolute after:inset-0 hover:text-text"
          to={placePath(item.id, place)}
        >
          <bdi>{item.title ?? UNTITLED}</bdi>
        </InternalLink>
      </p>
    </li>
  );
});

function Day({ name, entries }: Readonly<{ name: string; entries: ReadonlyArray<Entry> }>) {
  const id = useId();

  return (
    <section aria-labelledby={id} className={`${DAY_GAP_CLASS} ${GRID_CLASS}`}>
      <h2 id={id} className={DAY_CLASS}>
        {name}
      </h2>
      <ul role="list" className={ENTRIES_CLASS}>
        {entries.map((entry) => (
          <DayEntry key={`${entry.kind}:${String(entry.id)}`} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

export function HighlightDays({
  state: { next, more },
  entries,
  loadMore,
}: Readonly<{ state: Ready; entries: ReadonlyArray<Entry>; loadMore: () => boolean }>) {
  const [now] = useState(Date.now);
  const days = useMemo(
    () => [...Map.groupBy(entries, ({ date }) => dayLabel(date, now))],
    [entries, now],
  );
  const { list, more: press } = useLoadMoreFocus<HTMLDivElement>(loadMore, {
    count: entries.length,
    more,
    row: "[data-entry]",
    link: "a",
  });

  return (
    <div ref={list}>
      {days.map(([name, ofDay]) => (
        <Day key={name} name={name} entries={ofDay} />
      ))}
      {next === null ? null : (
        <ContentColumn className="pt-8">
          <LoadMore more={more} failedText={HIGHLIGHTS_PAGE.loadMoreFailed} loadMore={press} />
        </ContentColumn>
      )}
    </div>
  );
}
