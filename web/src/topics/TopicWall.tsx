import type { RefObject } from "react";

import type { TopicItem } from "../../../src/core/contract/topic-overview-contract.ts";
import { ItemPicture } from "../frame/ItemPicture.tsx";
import { useWallItem } from "./use-wall-item.ts";

export function TopicWall({
  items,
  pane,
}: Readonly<{ items: ReadonlyArray<TopicItem>; pane: RefObject<HTMLElement | null> }>) {
  const item = useWallItem(items, pane);

  return item === null ? null : <ItemPicture key={item.id} image={item.image} />;
}
