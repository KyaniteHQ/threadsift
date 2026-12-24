import type { RefObject } from "react";

import type { TopicItem } from "../../src/core/contract/topic-overview-contract.ts";
import { topicItemIds } from "./topic-state.ts";
import { useAttendedRow } from "./use-attended-row.ts";
import { useShownRows } from "./use-hidden.ts";

export function useWallItem(
  items: ReadonlyArray<TopicItem>,
  pane: RefObject<HTMLElement | null>,
): TopicItem | null {
  const attended = useAttendedRow(pane);
  const pictured = useShownRows(items, topicItemIds).filter(({ image }) => image !== null);

  return pictured.find(({ id }) => id === attended) ?? pictured[0] ?? null;
}
