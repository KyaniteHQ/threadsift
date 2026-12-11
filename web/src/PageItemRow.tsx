import { memo, useId } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../src/core/contract/reader-text.ts";
import type { TodayItem } from "../../src/core/contract/today-contract.ts";
import { InternalLink } from "./InternalLink.tsx";
import { SavedTime } from "./SavedTime.tsx";
import { SOURCE_LABELS } from "./text.ts";

export const PageItemRow = memo(function PageItemRow({
  item,
  now,
  note = null,
}: Readonly<{ item: TodayItem; now: number; note?: string | null }>) {
  const summaryId = `${useId()}-sum`;

  return (
    <li>
      <article className="rl-row">
        <p className="it-meta">
          <span className="src">{SOURCE_LABELS[item.source]}</span>
          <SavedTime savedAt={item.savedAt} now={now} />
        </p>
        <h2 dir="auto" className="rl-title">
          <InternalLink
            className="rl-open"
            to={itemPath(item.id)}
            aria-describedby={item.summary === null ? undefined : summaryId}
          >
            {item.title ?? UNTITLED}
          </InternalLink>
        </h2>
        {item.summary === null ? null : (
          <p id={summaryId} className="rl-sum tp-sum" dir="auto">
            {item.summary}
          </p>
        )}
        {note === null ? null : <p className="label">{note}</p>}
      </article>
    </li>
  );
});
