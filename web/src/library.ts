import { useCallback, useMemo, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { putReadingProgress, regenerateDigest, removeItem, saveLink } from "./api.ts";
import type { SaveTarget, SaveResult } from "./api.ts";
import { useVisitor, useLoadedDatabase } from "./database-context.ts";
import { isSearching, queryOf, useFilters } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { useItemPolling } from "./item-polling.ts";
import { useReads } from "./list-reads.ts";
import type { Reads } from "./list-reads.ts";
import {
  processingIds,
  staleAfter,
  survivorOf,
  withKnown,
  withRead,
  withReadingProgress,
  withoutItem,
} from "./list-state.ts";
import type { ListState, SetList } from "./list-state.ts";
import { NO_PROGRESS_SENDER, createProgressSender } from "./progress-sender.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { useLatest } from "./use-latest.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly reloadSearch: () => void;
  readonly progress: ProgressSender;
  readonly forget: (id: number) => void;
  readonly remove: (
    id: number,
    whenGone: (survivor: number | null) => void,
  ) => Promise<number | null>;
}

interface Upkeep {
  readonly reads: Reads;
  readonly latest: RefObject<ListState>;
}

function useForget(setList: SetList, reads: Reads) {
  return useCallback(
    (id: number) => {
      setList((current) => withoutItem(current, id));
      reads.reload();
    },
    [reads, setList],
  );
}

function usePolling(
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

function useSave(reads: Reads, setList: SetList) {
  const database = useLoadedDatabase();

  return useCallback(
    async (target: SaveTarget): Promise<SaveResult> => {
      const result =
        target.kind === "paste"
          ? await saveLink(target.url)
          : await regenerateDigest(target.id, database);

      if (result.kind !== "item") return result;

      setList((current) =>
        withKnown(current, result.item, result.change === "added" ? "new" : "known"),
      );
      reads.reload();

      return result;
    },
    [database, reads, setList],
  );
}

function useKeepProgress(setList: SetList, { reads }: Readonly<Upkeep>): ProgressSender {
  const visitor = useVisitor();
  const sender = useMemo(
    () =>
      createProgressSender(putReadingProgress, {
        answered: ({ id, readingProgress }) => {
          setList((current) => withReadingProgress(current, id, readingProgress));
        },
        reconcile: reads.reload,
      }),
    [reads.reload, setList],
  );

  return visitor ? NO_PROGRESS_SENDER : sender;
}

function useRemove(setList: SetList, upkeep: Readonly<Upkeep>) {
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

export function useLibrary(sort: ItemSort) {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const { filters: chosen, ...changes } = useFilters();
  const filters = useMemo<ListQuery>(() => ({ ...chosen, sort }), [chosen, sort]);
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest);
  const upkeep = { reads, latest };
  const save = useSave(reads, setList);
  const progress = useKeepProgress(setList, upkeep);
  const remove = useRemove(setList, upkeep);
  const forget = useForget(setList, reads);
  usePolling(list, setList, upkeep, forget);

  const searching = useLatest(isSearching(filters));
  const reloadSearch = useCallback(() => {
    if (searching.current) reads.reload();
  }, [reads, searching]);

  const retry = useCallback(() => {
    setList((current) => ({ status: "loading", known: current.known }));
    reads.reload();
  }, [reads]);

  const know = useCallback((item: Readonly<Item>) => {
    setList((current) => withKnown(current, item));
  }, []);

  return {
    list,
    filters,
    save,
    progress,
    remove,
    forget,
    retry,
    know,
    reloadList: reads.reload,
    reloadSearch,
    more: reads.more,
    ...changes,
    query: queryOf(filters),
  };
}
