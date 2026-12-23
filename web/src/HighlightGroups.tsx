import { memo, useId } from "react";

import type { Entry } from "../../src/core/contract/highlights-page-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { NOT_FOUND } from "../../src/core/contract/reader-text.ts";
import { entryGroups, entryKey } from "./highlight-groups.ts";
import type { EntryGroup } from "./highlight-groups.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { Icon } from "./Icon.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { placePath } from "./place.ts";
import { QuoteText } from "./QuoteText.tsx";
import { SOURCE_LABELS } from "./text.ts";

type HighlightEntry = Extract<Entry, { kind: "highlight" }>;

function Quote({ entry }: Readonly<{ entry: HighlightEntry }>) {
  const goneId = useId();

  return (
    <>
      <InternalLink
        className="hp-open"
        to={placePath(entry.item.id, { kind: "highlight", id: entry.id })}
        aria-describedby={entry.found ? undefined : goneId}
      >
        <q className="hp-quote" dir="auto">
          <QuoteText text={entry.text} />
        </q>
      </InternalLink>
      {entry.found ? null : (
        <p id={goneId} className="hp-gone">
          {NOT_FOUND}
        </p>
      )}
    </>
  );
}

function OwnNote({ entry }: Readonly<{ entry: Entry }>) {
  return (
    <InternalLink className="hp-open hp-note" to={placePath(entry.item.id, { kind: "note" })}>
      <b>{HIGHLIGHTS_PAGE.kindNote}</b> <span dir="auto">{entry.text}</span>
    </InternalLink>
  );
}

const HighlightGroup = memo(function HighlightGroup({
  group: { item, entries },
}: Readonly<{ group: EntryGroup }>) {
  return (
    <li className="hp-group">
      {entries.map((entry) => (
        <div key={entryKey(entry)} className="hp-entry">
          {entry.kind === "highlight" ? <Quote entry={entry} /> : <OwnNote entry={entry} />}
        </div>
      ))}
      <InternalLink className="hp-from" to={itemPath(item.id)}>
        <Icon name={`source-${item.source}`} className="ic" label={SOURCE_LABELS[item.source]} />
        <strong dir="auto">{item.title ?? HIGHLIGHTS_PAGE.untitled}</strong>
      </InternalLink>
    </li>
  );
});

export function HighlightGroups({ entries }: Readonly<{ entries: ReadonlyArray<Entry> }>) {
  return entryGroups(entries).map((group) => <HighlightGroup key={group.key} group={group} />);
}
