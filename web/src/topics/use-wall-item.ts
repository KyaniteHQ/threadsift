import type { RefObject } from "react";

import type { TopicItem } from "../../../src/core/contract/topic-overview-contract.ts";
import { useAttendedRow } from "../store/use-attended-row.ts";
import { useShownRows } from "../store/use-hidden.ts";
import { topicItemIds } from "./topic-state.ts";

export function useWallItem(
  items: ReadonlyArray<TopicItem>,
  pane: RefObject<HTMLElement | null>,
): TopicItem | null {
  const attended = useAttendedRow(pane);
  const pictured = useShownRows(items, topicItemIds).filter(({ image }) => image !== null);

  return pictured.find(({ id }) => id === attended) ?? pictured[0] ?? null;
}
