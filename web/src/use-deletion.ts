import { useCallback } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { useLoadedDatabase } from "./database-context.ts";
import { forgetDrafts } from "./database-storage.ts";
import type { Writes } from "./library.ts";
import type { ListState } from "./list-state.ts";
import { DELETED } from "./reader-text.ts";
import { survivorOf } from "./reading-order.ts";
import type { Reading } from "./reading-order.ts";
import type { Route } from "./routing.ts";
import { useLatest } from "./use-latest.ts";
import type { Heir } from "./use-return-focus.ts";

export function useDeletion({
  list,
  reading,
  route,
  heirRef,
  announce,
  remove,
}: Readonly<{
  list: ListState;
  reading: Reading;
  route: Route;
  heirRef: RefObject<Heir | null>;
  announce: (text: string) => void;
  remove: Writes["remove"];
}>): (item: Item) => Promise<void> {
  const { openId, visit, now, gone } = route;
  const database = useLoadedDatabase();
  const latest = useLatest({ list, reading });

  return useCallback(
    async (item: Item): Promise<void> => {
      announce("");

      await remove(item.id, () => {
        forgetDrafts(database, item.id);

        if (openId !== item.id || now().visit !== visit) return;

        heirRef.current = {
          id: survivorOf(latest.current.reading, latest.current.list, item.id),
        };
        gone(visit);
        announce(DELETED);
      });
    },
    [announce, database, gone, heirRef, latest, now, openId, remove, visit],
  );
}
