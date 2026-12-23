import { useCallback, useState } from "react";

import type { ItemImage } from "../../src/core/contract/item-image.ts";
import { useShell } from "./shell-context.ts";

export function ItemPicture({ image }: Readonly<{ image: ItemImage | null }>) {
  const { look } = useShell();
  const [broken, setBroken] = useState<string | null>(null);
  const url = image?.url ?? null;

  const fail = useCallback(() => {
    setBroken(url);
  }, [url]);

  if (url === null || url === broken || look.settings.images === "off") return null;

  return (
    <span className="it-pic">
      <img src={url} alt="" loading="lazy" decoding="async" onError={fail} />
    </span>
  );
}
