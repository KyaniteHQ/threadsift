import type { RefObject } from "react";

import { coverTextOf } from "../../../src/core/contract/cover-text.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { itemNameOf } from "../data/item-text.ts";
import { ItemArt } from "../frame/ItemArt.tsx";
import { useAttendedRow } from "../store/use-attended-row.ts";

export function WallPeek({
  items,
  resting,
  cardImages,
  pane,
}: Readonly<{
  items: ReadonlyArray<Item>;
  resting: Item | null;
  cardImages: boolean;
  pane: RefObject<HTMLElement | null>;
}>) {
  const attended = useAttendedRow(pane);
  const item = items.find(({ id }) => id === attended) ?? resting;

  return item === null ? null : (
    <div className="peek" data-topic={item.digestTopicColor ?? "none"} aria-hidden="true">
      {cardImages ? (
        <ItemArt
          key={item.id}
          source={item.source}
          image={item.image}
          cover={coverTextOf(item)}
          eager
        />
      ) : null}
      <strong dir="auto">{itemNameOf(item)}</strong>
      {item.summary === null ? null : <p dir="auto">{item.summary}</p>}
    </div>
  );
}
