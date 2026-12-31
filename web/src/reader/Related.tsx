import { memo, useId } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import type { Related as RelatedEntries } from "../../../src/core/contract/related-contract.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { RELATED_TITLE } from "./reader-text.ts";
import { ReaderSection } from "./ReaderSection.tsx";

const Entry = memo(function Entry({ entry }: Readonly<{ entry: RelatedEntries[number] }>) {
  const reasonId = useId();

  return (
    <li className="relative">
      <h3
        dir="auto"
        className="font-display text-row-read leading-row font-title tracking-row text-balance wrap-anywhere"
      >
        <InternalLink
          className="no-underline underline-offset-4 after:absolute after:inset-0 hover:underline"
          to={itemPath(entry.id)}
          aria-describedby={reasonId}
        >
          {entry.title ?? UNTITLED}
        </InternalLink>
      </h3>
      <p id={reasonId} dir="auto" className="mt-1 text-body text-muted wrap-anywhere">
        {entry.reason}
      </p>
    </li>
  );
});

export function Related({ entries }: Readonly<{ entries: RelatedEntries }>) {
  return entries.length === 0 ? null : (
    <ReaderSection name={RELATED_TITLE}>
      <ul role="list" className="grid gap-5">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
    </ReaderSection>
  );
}
