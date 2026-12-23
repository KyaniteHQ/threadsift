import type { Item } from "../../src/core/contract/item-wire.ts";
import { Icon } from "./Icon.tsx";
import { SourceLogo, hasLogo } from "./SourceLogo.tsx";
import { tagHue } from "./tag-hue.ts";

export function ItemCover({ item }: Readonly<{ item: Item }>) {
  const { source } = item;

  return (
    <div
      className="it-media it-tile"
      data-topic={item.digestTopicKey === null ? undefined : tagHue(item.digestTopicKey)}
      aria-hidden="true"
    >
      {hasLogo(source) ? (
        <SourceLogo source={source} />
      ) : (
        <Icon name={`source-${source}`} className="ic" />
      )}
    </div>
  );
}
