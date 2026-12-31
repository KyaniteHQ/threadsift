import { useEffect, useEffectEvent } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";

const ROWS_BEFORE_END = 10;

export function useNearEnd(
  list: RefObject<HTMLElement | null>,
  items: ReadonlyArray<Item>,
  active: boolean,
  reached: () => boolean,
): void {
  const onReached = useEffectEvent(reached);

  useEffect(() => {
    if (!active) return NOTHING;

    const rows = list.current?.querySelectorAll("[data-key]");
    const last = items.length - 1;

    const watched = [Math.max(0, last - ROWS_BEFORE_END + 1), last].flatMap((at) => {
      const row = rows?.[at];

      return row === undefined ? [] : [row];
    });

    const watcher = new IntersectionObserver((seen) => {
      if (seen.some((each) => each.isIntersecting)) onReached();
    });

    for (const row of watched) watcher.observe(row);

    return () => {
      watcher.disconnect();
    };
  }, [active, items, list]);
}
