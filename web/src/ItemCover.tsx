import type { Item } from "../../src/core/contract/item-wire.ts";
import { Icon } from "./Icon.tsx";
import { tagHue } from "./tag-hue.ts";

export function ItemCover({ item }: Readonly<{ item: Item }>) {
  return (
    <div
      className="it-media it-tile"
      data-tag={item.digestTopic === null ? undefined : tagHue(item.digestTopic)}
      aria-hidden="true"
    >
      <Icon name={`source-${item.source}`} className="ic" />
    </div>
  );
}
