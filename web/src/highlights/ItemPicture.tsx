import { useCallback, useState } from "react";

import type { Entry } from "../../../src/core/contract/highlights-page-contract.ts";
import { useShell } from "../frame/shell-context.ts";

export function ItemPicture({ image }: Pick<Entry["item"], "image">) {
  const { look } = useShell();
  const [broken, setBroken] = useState<string | null>(null);
  const url = image?.url ?? null;

  const fail = useCallback(() => {
    setBroken(url);
  }, [url]);

  if (look.settings.images === "off" || url === null || url === broken) return null;

  return (
    <span className="it-pic">
      <img src={url} alt="" loading="lazy" decoding="async" onError={fail} />
    </span>
  );
}
