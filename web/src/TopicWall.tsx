import type { RefObject } from "react";

import type { TopicItem } from "../../src/core/contract/topic-overview-contract.ts";
import { ItemPicture } from "./ItemPicture.tsx";
import { useAttendedRow } from "./use-attended-row.ts";

export function TopicWall({
  items,
  pane,
}: Readonly<{ items: ReadonlyArray<TopicItem>; pane: RefObject<HTMLElement | null> }>) {
  const attended = useAttendedRow(pane);
  const pictured = items.filter(({ image }) => image !== null);
  const item = pictured.find(({ id }) => id === attended) ?? pictured[0];

  return item === undefined ? null : <ItemPicture key={item.id} image={item.image} />;
}
