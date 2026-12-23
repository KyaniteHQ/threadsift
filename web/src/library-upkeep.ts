import { useCallback } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { pathOf } from "./address.ts";
import { removeItem } from "./api.ts";
import { useLoadedDatabase, useVisitor } from "./database-context.ts";
import { useItemPolling } from "./item-polling.ts";
import type { Reads } from "./list-reads.ts";
import { processingIds, staleAfter, withRead, withoutItem } from "./list-state.ts";
import type { ListState, SetList } from "./list-state.ts";
import { useRoute } from "./navigate-context.ts";

export interface Upkeep {
  readonly reads: Reads;
  readonly latest: RefObject<ListState>;
}

export function useRemove(setList: SetList, reads: Reads) {
  const database = useLoadedDatabase();

  return useCallback(
    async (id: number, whenGone: () => void): Promise<void> => {
      await removeItem(id, database);

      flushSync(() => {
        setList((current) => withoutItem(current, id));
        whenGone();
      });

      reads.reload();
    },
    [database, reads, setList],
  );
}

export function useForget(setList: SetList, reads: Reads) {
  const { now, gone } = useRoute();

  return useCallback(
    (id: number) => {
      const { address, visit } = now();

      setList((current) => withoutItem(current, id));
      reads.reload();

      if (itemIdOf(pathOf(address)) === id) gone(visit);
    },
    [gone, now, reads, setList],
  );
}

export function usePolling(
  list: Readonly<ListState>,
  setList: SetList,
  upkeep: Readonly<Upkeep>,
  onGone: (id: number) => void,
): void {
  const { reads, latest } = upkeep;

  const onRead = useCallback(
    (read: Readonly<Item>) => {
      const stale = staleAfter(latest.current, read);

      if (stale !== null) reads.refresh(stale);

      setList((current) => withRead(current, read));
    },
    [latest, reads, setList],
  );

  const visitor = useVisitor();
  useItemPolling(visitor ? "" : processingIds(list), onRead, onGone, reads.ticket);
}
