import { memo, useId } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Related as RelatedEntries } from "../../src/core/contract/related-contract.ts";
import { InternalLink } from "./InternalLink.tsx";
import { RELATED } from "./reader-text.ts";
import { SOURCE_LABELS } from "./text.ts";

const Entry = memo(function Entry({ entry }: Readonly<{ entry: RelatedEntries[number] }>) {
  const reasonId = useId();

  return (
    <li className="rel-entry">
      <p className="rel-src">{SOURCE_LABELS[entry.source]}</p>
      <h4 className="rel-title" dir="auto">
        <InternalLink className="rel-link" to={itemPath(entry.id)} aria-describedby={reasonId}>
          {entry.title ?? RELATED.untitled}
        </InternalLink>
      </h4>
      <p id={reasonId} className="rel-reason" dir="auto">
        {entry.reason}
      </p>
    </li>
  );
});

export function Related({ entries, id }: Readonly<{ entries: RelatedEntries; id: string }>) {
  if (entries.length === 0) return null;

  return (
    <section id={id} className="rel">
      <h3 className="rd-h" tabIndex={-1}>
        {RELATED.title}
      </h3>
      <ul role="list" className="rel-list">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}
