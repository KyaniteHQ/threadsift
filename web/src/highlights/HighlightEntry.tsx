import { useId } from "react";

import type { Entry } from "../../../src/core/contract/highlights-page-contract.ts";
import { NOT_FOUND } from "../../../src/core/contract/reader-text.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { UNKNOWN_LANGUAGE, languageOf } from "../base/language.ts";
import { placePath } from "../base/place.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { QuoteText } from "../kit/QuoteText.tsx";

function NoteText({ text }: Readonly<{ text: string }>) {
  return (
    <>
      <b>{HIGHLIGHTS_PAGE.kindNote}</b>{" "}
      <span dir="auto" lang={UNKNOWN_LANGUAGE}>
        {text}
      </span>
    </>
  );
}

function Quote({ entry }: Readonly<{ entry: Extract<Entry, { kind: "highlight" }> }>) {
  const goneId = useId();

  return (
    <>
      <InternalLink
        className="hp-open"
        to={placePath(entry.item.id, { kind: "highlight", id: entry.id })}
        aria-describedby={entry.found ? undefined : goneId}
      >
        <q className="hp-quote" dir="auto" lang={languageOf(entry.language)}>
          <QuoteText text={entry.text} />
        </q>
      </InternalLink>
      {entry.found ? null : (
        <p id={goneId} className="hp-gone">
          {NOT_FOUND}
        </p>
      )}
      {entry.note === null ? null : (
        <p className="hp-note">
          <NoteText text={entry.note} />
        </p>
      )}
    </>
  );
}

function OwnNote({ entry }: Readonly<{ entry: Entry }>) {
  return (
    <InternalLink className="hp-open hp-note" to={placePath(entry.item.id, { kind: "note" })}>
      <NoteText text={entry.text} />
    </InternalLink>
  );
}

export function HighlightEntry({ entry }: Readonly<{ entry: Entry }>) {
  return (
    <div className="hp-entry">
      {entry.kind === "highlight" ? <Quote entry={entry} /> : <OwnNote entry={entry} />}
    </div>
  );
}
