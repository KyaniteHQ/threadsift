import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { SaveResult, SaveTarget } from "./api.ts";
import type { Attention } from "./ItemRow.tsx";
import { readFor } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { focusListStart, scrollToTop } from "./reveal.ts";
import type { Route } from "./routing.ts";
import { useLookup, useSharedRead } from "./use-lookup.ts";
import { attempt, retryTargetOf } from "./use-paste.ts";
import type { PasteQueue, PasteRequest, SaveOutcome } from "./use-paste.ts";

function useKeptPlace(list: ListState, retry: () => void, pane: RefObject<HTMLElement | null>) {
  const retried = useRef(false);

  const retryAndKeepPlace = useCallback(() => {
    retried.current = true;
    retry();
  }, [retry]);

  useEffect(() => {
    if (retried.current && list.status !== "loading" && pane.current !== null) {
      retried.current = false;
      focusListStart(pane.current);
    }
  }, [list.status, pane]);

  return retryAndKeepPlace;
}

function lostRow(list: ListState, query: string, attention: Attention): boolean {
  if (attention === null || list.status !== "ready") return false;

  const reloading = attention.focus && !readFor(list, query);

  return !reloading && !list.items.some((item) => item.id === attention.id);
}

function useOpenItem(list: ListState, query: string, { openId }: Route) {
  const [attention, setAttention] = useState<Attention>(
    openId === null ? null : { id: openId, focus: true },
  );

  const attended = useCallback(() => {
    setAttention(null);
  }, []);

  if (lostRow(list, query, attention)) setAttention(null);

  return { attention, attend: setAttention, attended };
}

function useSaveAndShow(
  save: (target: SaveTarget) => Promise<SaveResult>,
  pane: RefObject<HTMLElement | null>,
  sort: ItemSort,
) {
  return useCallback(
    async (target: SaveTarget): Promise<SaveOutcome> => {
      const result = await save(target);

      if (result.kind !== "item") return { kind: "notice", notice: result.kind };

      if (result.change === "added" && sort === "saved-newest" && pane.current !== null) {
        scrollToTop(pane.current);
      }

      return { kind: "item", itemId: result.item.id, change: result.change };
    },
    [pane, save, sort],
  );
}

function usePasteQueue() {
  const [requests, setRequests] = useState<ReadonlyArray<PasteRequest>>([]);
  const sequence = useRef(0);

  const retryItem = useCallback((item: Item) => {
    const target = retryTargetOf(item);

    if (target === null) return;

    sequence.current += 1;
    const queued: PasteRequest = { ...target, seq: sequence.current };

    setRequests((current) => [...current, queued]);
  }, []);

  const taken = useCallback((seq: number) => {
    setRequests((current) => current.filter((each) => each.seq !== seq));
  }, []);

  const next = requests[0] ?? null;
  const queue = useMemo<PasteQueue>(() => ({ next, taken }), [next, taken]);

  return { queue, retryItem };
}

export type RetryOpened = (target: SaveTarget) => Promise<SaveOutcome>;

function useRetryOpened(save: RetryOpened): RetryOpened {
  return useCallback((target: SaveTarget) => attempt(save, target), [save]);
}

export function useListActions(
  list: ListState,
  actions: Readonly<{
    save: (target: SaveTarget) => Promise<SaveResult>;
    retry: () => void;
    know: (item: Readonly<Item>) => void;
    query: string;
    filters: Readonly<{ sort: ItemSort }>;
  }>,
  pane: RefObject<HTMLElement | null>,
  route: Route,
) {
  const { attention, attend, attended } = useOpenItem(list, actions.query, route);
  const { lookupFailed, lookAgain } = useLookup(list, route, actions.know);

  useSharedRead(list, route, actions.know);

  const { queue, retryItem } = usePasteQueue();
  const saveAndShow = useSaveAndShow(actions.save, pane, actions.filters.sort);

  const tryAgain = useCallback(
    (item: Item) => {
      attend({ id: item.id, focus: true });
      retryItem(item);
    },
    [attend, retryItem],
  );

  return {
    attention,
    attend,
    attended,
    lookupFailed,
    lookAgain,
    queue,
    tryAgain,
    retryOpened: useRetryOpened(saveAndShow),
    saveAndShow,
    retryAndKeepPlace: useKeptPlace(list, actions.retry, pane),
  };
}
