import { memo } from "react";

import type { TopicItem } from "../../src/core/contract/topic-overview-contract.ts";
import { PageItemRow } from "./PageItemRow.tsx";
import { TOPIC_PAGE } from "./topic-text.ts";

export const TopicItemRow = memo(function TopicItemRow({
  item,
  now,
  flagged,
}: Readonly<{
  item: TopicItem;
  now: number;
  flagged: boolean;
}>) {
  return <PageItemRow item={item} now={now} note={flagged ? TOPIC_PAGE.notInOverview : null} />;
});
