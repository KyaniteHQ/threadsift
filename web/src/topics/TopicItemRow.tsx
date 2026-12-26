import { memo, useId } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import type { TopicItem } from "../../../src/core/contract/topic-overview-contract.ts";
import { ItemPicture } from "../frame/ItemPicture.tsx";
import { SourceMark } from "../frame/SourceMark.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";

export const TopicItemRow = memo(function TopicItemRow({ item }: Readonly<{ item: TopicItem }>) {
  const summaryId = useId();

  return (
    <li className="rl-row ti-row" data-key={item.id}>
      <h3 className="ti-name" dir="auto">
        <InternalLink
          className="rl-open"
          to={itemPath(item.id)}
          aria-describedby={item.summary === null ? undefined : summaryId}
        >
          <bdi>{item.title ?? UNTITLED}</bdi>
        </InternalLink>
      </h3>
      <p className="ti-from">
        <SourceMark source={item.source} />
      </p>
      {item.summary === null ? null : (
        <p id={summaryId} className="ti-sum" dir="auto">
          {item.summary}
        </p>
      )}
      <ItemPicture image={item.image} />
    </li>
  );
});
