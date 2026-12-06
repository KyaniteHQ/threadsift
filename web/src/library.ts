import { type RefObject, useCallback, useMemo, useState } from "react";
import { flushSync } from "react-dom";

import type { ReadState } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import {
  type SaveTarget,
  type SaveResult,
  putReadState,
  putReadingProgress,
  regenerateDigest,
  removeItem,
  saveLink,
} from "./api.ts";
import { useDemoMode } from "./database-context.ts";
import { isFiltered, useFilters } from "./filters.ts";
import { useItemPolling } from "./item-polling.ts";
import { type Reads, useReads } from "./list-reads.ts";
import {
  type ListState,
  type SetList,
  processingIds,
  sameItem,
  survivorOf,
  withKnown,
  withRead,
  withReadState,
  withReadingProgress,
  withoutItem,
} from "./list-state.ts";
import {
  NO_PROGRESS_SENDER,
  type ProgressSender,
  createProgressSender,
} from "./progress-sender.ts";
import { useLatest } from "./use-latest.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly setRead: (id: number, state: ReadState) => Promise<void>;
  readonly progress: ProgressSender;
  readonly forget: (id: number) => void;
  readonly remove: (
    id: number,
    whenGone: (survivor: number | null) => void,
  ) => Promise<number | null>;
}

interface Upkeep {
  readonly reads: Reads;
  readonly unfiltered: RefObject<boolean>;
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
  const { reads, unfiltered, latest } = upkeep;

  const onRead = useCallback(
    (read: Readonly<Item>) => {
      const was = latest.current.known.find((item) => item.id === read.id);

      if (was === undefined || !sameItem(was, read)) {
        reads.reload();
      }

      setList((current) => withRead(current, read, unfiltered.current));
    },
    [latest, reads, setList, unfiltered],
  );

  const demo = useDemoMode();
  useItemPolling(demo ? "" : processingIds(list), onRead, onGone, reads.ticket);
}

function useSave(reads: Reads, setList: SetList) {
  return useCallback(
    async (target: SaveTarget): Promise<SaveResult> => {
      const result =
        target.kind === "paste" ? await saveLink(target.url) : await regenerateDigest(target.id);

      if (result.kind !== "saved") return result;

      setList((current) => withKnown(current, result.item));
      reads.reload();

      return result;
    },
    [reads, setList],
  );
}

function useSetRead(setList: SetList, upkeep: Readonly<Upkeep>) {
  const { reads, unfiltered } = upkeep;

  return useCallback(
    async (id: number, readState: ReadState): Promise<void> => {
      const answered = await putReadState(id, readState);

      flushSync(() => {
        setList((current) => withReadState(current, id, answered.readState, unfiltered.current));
      });

      reads.reload();
    },
    [reads, setList, unfiltered],
  );
}

function useKeepProgress(setList: SetList, { reads }: Readonly<Upkeep>): ProgressSender {
  const demo = useDemoMode();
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

  return demo ? NO_PROGRESS_SENDER : sender;
}

function useRemove(setList: SetList, upkeep: Readonly<Upkeep>) {
  const { reads, latest } = upkeep;

  return useCallback(
    async (id: number, whenGone: (survivor: number | null) => void): Promise<number | null> => {
      await removeItem(id);

      const survivor = survivorOf(latest.current, id);

      flushSync(() => {
        setList((current) => withoutItem(current, id));
        whenGone(survivor);
      });

      reads.reload();

      return survivor;
    },
    [latest, reads, setList],
  );
}

export function useLibrary() {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const { filters, ...changes } = useFilters();
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest);
  const unfiltered = useLatest(!isFiltered(filters));
  const upkeep = { reads, unfiltered, latest };
  const save = useSave(reads, setList);
  const setRead = useSetRead(setList, upkeep);
  const progress = useKeepProgress(setList, upkeep);
  const remove = useRemove(setList, upkeep);
  const forget = useForget(setList, reads);
  usePolling(list, setList, upkeep, forget);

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
    setRead,
    progress,
    remove,
    forget,
    retry,
    know,
    reloadList: reads.reload,
    more: reads.more,
    ...changes,
  };
}
