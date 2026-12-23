import { memo, useId } from "react";

import type { Source } from "../../src/core/contract/item-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../src/core/contract/reader-text.ts";
import { InternalLink } from "./InternalLink.tsx";
import { SavedTime } from "./SavedTime.tsx";
import { SourceMark } from "./SourceMark.tsx";

export interface PageItem {
  readonly id: number;
  readonly source: Source;
  readonly title: string | null;
  readonly summary: string | null;
  readonly savedAt: number;
}

export const PageItemRow = memo(function PageItemRow({
  item,
  now,
}: Readonly<{ item: PageItem; now: number }>) {
  const summaryId = `${useId()}-sum`;

  return (
    <li>
      <article className="rl-row">
        <p className="it-meta">
          <span className="src">
            <SourceMark source={item.source} />
          </span>
          <SavedTime savedAt={item.savedAt} now={now} />
        </p>
        <h3 dir="auto" className="rl-title">
          <InternalLink
            className="rl-open"
            to={itemPath(item.id)}
            aria-describedby={item.summary === null ? undefined : summaryId}
          >
            {item.title ?? UNTITLED}
          </InternalLink>
        </h3>
        {item.summary === null ? null : (
          <p id={summaryId} className="rl-sum" dir="auto">
            {item.summary}
          </p>
        )}
      </article>
    </li>
  );
});
