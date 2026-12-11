import { memo, useId } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { TopicItem } from "../../src/core/contract/topic-overview-contract.ts";
import { InternalLink } from "./InternalLink.tsx";
import { SavedTime } from "./SavedTime.tsx";
import { SOURCE_LABELS } from "./text.ts";
import { TOPIC_PAGE } from "./topic-text.ts";

function TopicItemMeta({ item, now }: Readonly<{ item: TopicItem; now: number }>) {
  return (
    <p className="it-meta">
      <span className="src">{SOURCE_LABELS[item.source]}</span>
      <SavedTime savedAt={item.savedAt} now={now} />
    </p>
  );
}

export const TopicItemRow = memo(function TopicItemRow({
  item,
  now,
  flagged,
}: Readonly<{
  item: TopicItem;
  now: number;
  flagged: boolean;
}>) {
  const base = useId();
  const summaryId = `${base}-sum`;

  return (
    <li>
      <article className="rl-row">
        <TopicItemMeta item={item} now={now} />
        <h2 dir="auto" className="rl-title">
          <InternalLink className="rl-open" to={itemPath(item.id)} aria-describedby={summaryId}>
            {item.title}
          </InternalLink>
        </h2>
        <p id={summaryId} className="rl-sum tp-sum" dir="auto">
          {item.summary}
        </p>
        {flagged ? <p className="label">{TOPIC_PAGE.notInOverview}</p> : null}
      </article>
    </li>
  );
});
