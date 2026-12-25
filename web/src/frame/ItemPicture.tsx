import { useCallback, useState } from "react";

import type { IndexTopic } from "../../../src/core/contract/topic-index-contract.ts";
import { Cover } from "./ItemArt.tsx";
import { useShell } from "./shell-context.ts";

export function ItemPicture({
  image,
  source = null,
  cover = null,
}: Readonly<Pick<IndexTopic, "image"> & Partial<Pick<IndexTopic, "source" | "cover">>>) {
  const { look } = useShell();
  const [broken, setBroken] = useState<string | null>(null);
  const url = image?.url ?? null;

  const fail = useCallback(() => {
    setBroken(url);
  }, [url]);

  if (look.settings.images === "off") return null;

  if (url === null || url === broken) {
    return source === null ? null : <Cover source={source} cover={cover} />;
  }

  return (
    <span className="it-pic">
      <img src={url} alt="" loading="lazy" decoding="async" onError={fail} />
    </span>
  );
}
