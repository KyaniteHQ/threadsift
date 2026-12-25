import { useCallback, useEffect } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Route } from "../base/routing.ts";
import { useLatest } from "../base/use-latest.ts";
import { useLibraryStore } from "./library-store.ts";
import type { ListState } from "./list-state.ts";
import { pressedOf } from "./pressed-item.ts";
import { survivorOf } from "./reading-order.ts";
import type { Reading } from "./reading-order.ts";
import { useHidden } from "./use-hidden.ts";
import type { Heir } from "./use-return-focus.ts";

export function useDeletion({
  list,
  reading,
  route: { openId, visit, gone },
  heirRef,
}: Readonly<{
  list: ListState;
  reading: Reading;
  route: Route;
  heirRef: RefObject<Heir | null>;
}>): (item: Item) => void {
  const { deletions } = useLibraryStore();
  const latest = useLatest({ list, reading });
  const hidden = useHidden();
  const leaves = openId !== null && hidden.has(openId);

  useEffect(() => {
    if (leaves) gone(visit);
  }, [gone, leaves, visit]);

  return useCallback(
    (item: Item): void => {
      const id = survivorOf(latest.current.reading, latest.current.list, item.id);

      if (deletions.press(pressedOf(item))) heirRef.current = { id };
    },
    [deletions, heirRef, latest],
  );
}
