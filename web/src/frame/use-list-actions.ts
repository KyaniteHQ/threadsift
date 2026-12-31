import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isItem } from "../base/address.ts";
import { focusListStart } from "../base/reveal.ts";
import type { Route } from "../base/routing.ts";
import { attempt, retryTargetOf } from "../paste/use-paste.ts";
import type { PasteQueue, PasteRequest, Save, SaveOutcome } from "../paste/use-paste.ts";
import type { SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { drawnRows, readFor } from "../store/list-state.ts";
import type { ListState } from "../store/list-state.ts";
import type { Attention } from "../store/use-attention.ts";
import { useLookup } from "../store/use-lookup.ts";

function isCovered(now: Route["now"]): boolean {
  return isItem(now().address);
}

function useKeptPlace(
  list: ListState,
  retry: () => void,
  pane: RefObject<HTMLElement | null>,
  now: Route["now"],
) {
  const retried = useRef(false);

  const retryAndKeepPlace = useCallback(() => {
    retried.current = true;
    retry();
  }, [retry]);

  useEffect(() => {
    if (retried.current && list.status !== "loading" && pane.current !== null) {
      retried.current = false;
      if (!isCovered(now)) focusListStart(pane.current);
    }
  }, [list.status, now, pane]);

  return retryAndKeepPlace;
}

function lostRow(list: ListState, query: string, attention: Attention): boolean {
  if (attention === null || list.status !== "ready") return false;

  const reloading = attention.focus && !readFor(list, query);

  return !reloading && !drawnRows(list).some((item) => item.id === attention.id);
}

function useRowAttention(list: ListState, query: string, { openId }: Route) {
  const [attention, setAttention] = useState<Attention>(null);

  const attended = useCallback(() => {
    setAttention(null);
  }, []);

  const covered = attention !== null && openId !== null;

  if (covered || lostRow(list, query, attention)) setAttention(null);

  return { attention, attend: setAttention, attended };
}

function usePasteQueue() {
  const [requests, setRequests] = useState<ReadonlyArray<PasteRequest>>([]);
  const sequence = useRef(0);

  const enqueue = useCallback((target: SaveTarget) => {
    sequence.current += 1;
    const queued: PasteRequest = { ...target, seq: sequence.current };

    setRequests((current) => [...current, queued]);
  }, []);

  const taken = useCallback((seq: number) => {
    setRequests((current) => current.filter((each) => each.seq !== seq));
  }, []);

  const next = requests[0] ?? null;
  const queue = useMemo<PasteQueue>(() => ({ next, taken }), [next, taken]);

  return { queue, enqueue };
}

export type RetryOpened = (target: SaveTarget) => Promise<SaveOutcome>;

function useRetryOpened(save: Save): RetryOpened {
  const { keep } = useLibraryStore().deletions;

  return useCallback((target: SaveTarget) => attempt(save, target, keep), [keep, save]);
}

export function useListActions(
  list: ListState,
  actions: Readonly<{
    save: Save;
    retry: () => void;
    query: string;
  }>,
  pane: RefObject<HTMLElement | null>,
  route: Route,
) {
  const { attention, attend, attended } = useRowAttention(list, actions.query, route);
  const { openId, visit } = route;
  const { lookupFailed, lookAgain } = useLookup(list, openId, visit, route.gone);

  const { queue, enqueue } = usePasteQueue();

  const tryAgain = useCallback(
    (item: Item) => {
      const target = retryTargetOf(item);

      attend({ id: item.id, focus: true });

      if (target !== null) enqueue(target);
    },
    [attend, enqueue],
  );

  return {
    attention,
    attend,
    attended,
    lookupFailed,
    lookAgain,
    queue,
    enqueue,
    tryAgain,
    retryOpened: useRetryOpened(actions.save),
    save: actions.save,
    retryAndKeepPlace: useKeptPlace(list, actions.retry, pane, route.now),
  };
}
