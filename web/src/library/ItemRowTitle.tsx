import { useCallback } from "react";
import type { RefObject } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { useInternalLink } from "../base/routing.ts";
import type { RowIds } from "./ItemRowParts.tsx";
import { WithBreaks } from "./WithBreaks.tsx";

const URL_BREAKS = /(?<=\/)/u;

export function RowTitle({
  item,
  ids,
  link,
  open,
}: Readonly<{
  item: Item;
  ids: RowIds;
  link: RefObject<HTMLAnchorElement | null>;
  open: (id: number) => void;
}>) {
  const choose = useInternalLink(
    useCallback(() => {
      open(item.id);
    }, [item.id, open]),
  );

  return (
    <h3 dir="auto" id={ids.title} className="it-title">
      <a
        ref={link}
        id={ids.open}
        className="it-open"
        aria-labelledby={`${ids.open} ${ids.meta}`}
        href={itemPath(item.id)}
        onClick={choose}
      >
        <span className="it-name">
          {item.shownTitle ?? <WithBreaks text={shownUrl(item.normalizedUrl)} at={URL_BREAKS} />}
        </span>
      </a>
    </h3>
  );
}
