import { useCallback } from "react";
import type { MouseEvent } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { HIGHLIGHTS_TITLE, NOT_FOUND } from "../../../src/core/contract/reader-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { MarkedQuote } from "../kit/QuoteText.tsx";
import { NOTE_TEXT_CLASS } from "../kit/text-class.ts";
import { useHighlights } from "./highlights-context.ts";
import { NOTE_CLASS, SIDE_HEADING_CLASS } from "./reader-class.ts";
import { NO_HIGHLIGHTS } from "./reader-text.ts";

const QUOTE_CLASS = "line-clamp-6 font-read text-body leading-ui wrap-anywhere";

function Entry({ highlight }: Readonly<{ highlight: Highlight }>) {
  const { show } = useHighlights();
  const visitor = useVisitor();
  const { id, note, selector, status } = highlight;
  const attached = status === "attached";

  const showIt = useCallback(
    ({ currentTarget }: Readonly<Pick<MouseEvent<HTMLElement>, "currentTarget">>): void => {
      show(highlight, currentTarget);
    },
    [show, highlight],
  );

  const quote = (
    <span className={QUOTE_CLASS} dir="auto">
      <MarkedQuote text={selector.exact} />
    </span>
  );

  return (
    <li data-entry={id} tabIndex={-1}>
      {attached || !visitor ? (
        <button
          type="button"
          className="relative -my-3 block w-full py-3 text-start"
          onClick={showIt}
        >
          {quote}
        </button>
      ) : (
        quote
      )}
      {note.body === null ? null : (
        <p className={`mt-1.5 line-clamp-6 ${NOTE_TEXT_CLASS}`} dir="auto">
          {note.body}
        </p>
      )}
      {attached ? null : <p className="mt-1.5 text-meta text-muted">{NOT_FOUND}</p>}
    </li>
  );
}

export function HighlightList({ selectable }: Readonly<{ selectable: boolean }>) {
  const { items } = useHighlights();

  if (items.length === 0 && !selectable) return null;

  return (
    <section>
      <h2 className={SIDE_HEADING_CLASS}>{HIGHLIGHTS_TITLE}</h2>
      {items.length === 0 ? (
        <p className={NOTE_CLASS}>{NO_HIGHLIGHTS}</p>
      ) : (
        <ul role="list" className="grid gap-5">
          {items.map((highlight) => (
            <Entry key={highlight.id} highlight={highlight} />
          ))}
        </ul>
      )}
    </section>
  );
}
