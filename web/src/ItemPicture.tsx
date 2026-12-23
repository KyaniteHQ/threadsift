import { useCallback, useState } from "react";

import type { CoverText } from "../../src/core/contract/cover-text.ts";
import type { ItemImage } from "../../src/core/contract/item-image.ts";
import { Cover } from "./ItemArt.tsx";
import { useShell } from "./shell-context.ts";

export function ItemPicture({
  image,
  cover = null,
}: Readonly<{ image: ItemImage | null; cover?: CoverText | null }>) {
  const { look } = useShell();
  const [broken, setBroken] = useState<string | null>(null);
  const url = image?.url ?? null;

  const fail = useCallback(() => {
    setBroken(url);
  }, [url]);

  if (look.settings.images === "off") return null;

  if (url === null || url === broken) return cover === null ? null : <Cover cover={cover} />;

  return (
    <span className="it-pic">
      <img src={url} alt="" loading="lazy" decoding="async" onError={fail} />
    </span>
  );
}
