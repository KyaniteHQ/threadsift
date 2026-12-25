import { useId } from "react";

import type { LostHighlightProposal } from "../../../src/core/contract/proposal-contract.ts";
import { NOT_FOUND } from "../../../src/core/contract/reader-text.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { placePath } from "../base/place.ts";
import { LOST_HIGHLIGHT_EFFECT } from "../base/proposals-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { QuoteText } from "../kit/QuoteText.tsx";

export function LostHighlightBody({ proposal }: Readonly<{ proposal: LostHighlightProposal }>) {
  const { highlight } = proposal;
  const { item } = highlight;
  const quoteId = useId();
  const to = placePath(item.id, { kind: "highlight", id: highlight.id });

  return (
    <>
      <h2 className="pr-effect" tabIndex={-1}>
        {LOST_HIGHLIGHT_EFFECT}
      </h2>
      <blockquote id={quoteId} className="pr-quote" dir="auto">
        <QuoteText text={highlight.quote} />
      </blockquote>
      <p className="hp-gone">{NOT_FOUND}</p>
      <InternalLink className="pr-side" to={to} aria-describedby={quoteId}>
        {item.title === null ? HIGHLIGHTS_PAGE.untitled : <bdi dir="auto">{item.title}</bdi>}
      </InternalLink>
    </>
  );
}
