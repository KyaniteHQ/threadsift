import { useCallback } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { removeItem } from "./api.ts";
import { useLoadedDatabase, useVisitor } from "./database-context.ts";
import { useItemPolling } from "./item-polling.ts";
import type { Reads } from "./list-reads.ts";
import { processingIds, staleAfter, survivorOf, withRead, withoutItem } from "./list-state.ts";
import type { ListState, SetList } from "./list-state.ts";

export interface Upkeep {
  readonly reads: Reads;
  readonly latest: RefObject<ListState>;
}

export function useRemove(setList: SetList, upkeep: Readonly<Upkeep>) {
  const { reads, latest } = upkeep;
  const database = useLoadedDatabase();

  return useCallback(
    async (id: number, whenGone: (survivor: number | null) => void): Promise<number | null> => {
      await removeItem(id, database);

      const survivor = survivorOf(latest.current, id);

      flushSync(() => {
        setList((current) => withoutItem(current, id));
        whenGone(survivor);
      });

      reads.reload();

      return survivor;
    },
    [database, latest, reads, setList],
  );
}

export function useForget(setList: SetList, reads: Reads) {
  return useCallback(
    (id: number) => {
      setList((current) => withoutItem(current, id));
      reads.reload();
    },
    [reads, setList],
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
