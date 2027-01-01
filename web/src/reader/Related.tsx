import { memo, useId } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Related as RelatedEntries } from "../../../src/core/contract/related-contract.ts";
import { UNKNOWN_LANGUAGE, languageOf } from "../base/language.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { RELATED } from "./reader-text.ts";

const Entry = memo(function Entry({ entry }: Readonly<{ entry: RelatedEntries[number] }>) {
  const reasonId = useId();

  return (
    <li className="rel-entry">
      <h3
        className="rel-title"
        dir="auto"
        lang={entry.title === null ? undefined : languageOf(entry.titleLanguage)}
      >
        <InternalLink
          className="rel-link"
          to={itemPath(entry.id)}
          aria-describedby={entry.reason === null ? undefined : reasonId}
        >
          {entry.title ?? RELATED.untitled}
        </InternalLink>
      </h3>
      {entry.reason === null ? null : (
        <p id={reasonId} className="rel-reason" dir="auto" lang={UNKNOWN_LANGUAGE}>
          {entry.reason}
        </p>
      )}
    </li>
  );
});

export function Related({ entries, id }: Readonly<{ entries: RelatedEntries; id: string }>) {
  if (entries.length === 0) return null;

  return (
    <section id={id} className="rel">
      <h2 className="rd-h" tabIndex={-1}>
        {RELATED.title}
      </h2>
      <ul role="list" className="rel-list">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}
