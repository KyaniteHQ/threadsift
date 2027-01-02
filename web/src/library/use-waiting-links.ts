import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import type { DismissNotice } from "../../../src/core/contract/notice-contract.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingHead } from "../../../src/core/contract/waiting-contract.ts";
import { usePaged } from "../base/list-paging.ts";
import { MESSAGES } from "../base/messages.ts";
import { useLatest } from "../base/use-latest.ts";
import { usePolling } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import { useVisitor } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import type { WaitingRead } from "../store/queries.ts";
import { fetchEveryLinkAfter } from "../store/waiting-api.ts";
import { dismissed } from "./dismissed.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const QUIET_POLL_MS = 10 * MINUTE_MS;

const NONE_TRIED = "waiting-links-none-tried";

const NONE: WaitingHead = { total: 0, triesAgain: false, services: [], notices: [] };

function useEveryUrl(loaded: ReadonlyArray<string>, next: string | null) {
  const { waitingRemovals } = useLibraryStore();
  const ticket = useTicket();
  const latest = useLatest({ loaded, next });
  const [loadingAll, setLoadingAll] = useState(false);

  const everyUrl = useCallback(async (): Promise<ReadonlyArray<string>> => {
    const signal = ticket.take();

    const removed = new Set<string>();
    const noteRemoved = () => {
      for (const [url, state] of waitingRemovals.removing()) {
        if (state === "sending") removed.add(url);
      }
    };
    const leave = waitingRemovals.subscribe(noteRemoved);

    noteRemoved();
    MESSAGES.close(NONE_TRIED);
    setLoadingAll(latest.current.next !== null);

    try {
      const { loaded: first, next: cursor } = latest.current;
      const rest = await fetchEveryLinkAfter(cursor, signal);

      signal.throwIfAborted();

      return [...first, ...rest.map(({ url }) => url)].filter(
        (url) => !removed.has(url) && !waitingRemovals.removing().has(url),
      );
    } catch {
      if (!signal.aborted) MESSAGES.showLast(NONE_TRIED, { text: WAITING_LINKS.noneTried });

      return [];
    } finally {
      leave();
      setLoadingAll(false);
    }
  }, [latest, ticket, waitingRemovals]);

  return { everyUrl, loadingAll };
}

export function useWaitingLinks() {
  const client = useQueryClient();
  const { items, waitingRemovals } = useLibraryStore();
  const removing = useSyncExternalStore(waitingRemovals.subscribe, waitingRemovals.removing);
  const enabled = !useVisitor();
  const read = useInfiniteQuery({ ...WAITING, enabled });
  const { dataUpdatedAt, refetch } = read;
  const { pages, next, more, loadMore } = usePaged(read, WAITING);
  const { total, triesAgain, services, notices } = pages[0]?.head ?? NONE;
  const loaded = useMemo(() => pages.flatMap(({ links }) => links), [pages]);
  const links = loaded.filter(({ url }) => removing.get(url) !== "sending");

  usePolling(
    enabled,
    async () => {
      void refetch();

      const own = client.getQueryCache().find<WaitingRead>({ queryKey: WAITING.queryKey })?.promise;
      const found = (await own)?.pages ?? pages;
      const still = new Set(found.flatMap((page) => page.links.map(({ url }) => url)));
      const isFewer = (found[0]?.head?.total ?? total) < total;

      if (isFewer || loaded.some(({ url }) => !still.has(url))) items.reload();
    },
    triesAgain || services.length > 0 ? MINUTE_MS : QUIET_POLL_MS,
  );

  const reload = useCallback(() => {
    readAgain(client, WAITING.queryKey);
  }, [client]);

  const dismiss = useCallback(
    async (notice: DismissNotice) => {
      await dismissed(notice);
      await refetch();
    },
    [refetch],
  );

  const every = useEveryUrl(
    links.map(({ url }) => url),
    next,
  );

  return {
    services,
    notices,
    links,
    count: next === null ? links.length : total - (loaded.length - links.length),
    next,
    more,
    loadMore,
    ...every,
    removing,
    dismiss,
    readAt: dataUpdatedAt,
    failed: more === "reload-failed",
    reload,
    remove: waitingRemovals.press,
    undoRemove: waitingRemovals.keep,
  };
}
