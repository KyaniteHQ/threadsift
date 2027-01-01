import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

import type { DismissNotice } from "../../../src/core/contract/notice-contract.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { usePolling } from "../base/use-polling.ts";
import { useVisitor } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import { dismissed } from "./dismissed.ts";

const QUIET_POLL_MS = 10 * MINUTE_MS;

const NONE: WaitingLinks = { links: [], services: [], notices: [] };

export function useWaitingLinks() {
  const client = useQueryClient();
  const { items, waitingRemovals } = useLibraryStore();
  const removing = useSyncExternalStore(waitingRemovals.subscribe, waitingRemovals.removing);
  const enabled = !useVisitor();
  const read = useQuery({ ...WAITING, enabled });
  const { data = NONE, dataUpdatedAt, refetch } = read;
  const { links, services } = data;
  const waits = services.length > 0 || links.some(({ nextTryAt }) => nextTryAt !== null);

  usePolling(
    enabled,
    async () => {
      void refetch();

      const own = client
        .getQueryCache()
        .find<WaitingLinks>({ queryKey: WAITING.queryKey })?.promise;
      const found = (await own) ?? data;
      const still = new Set(found.links.map(({ url }) => url));

      if (links.some(({ url }) => !still.has(url))) items.reload();
    },
    waits ? MINUTE_MS : QUIET_POLL_MS,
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

  return {
    ...data,
    links: links.filter(({ url }) => removing.get(url) !== "sending"),
    removing,
    dismiss,
    readAt: dataUpdatedAt,
    failed: read.isFetched && !read.isSuccess,
    reload,
    remove: waitingRemovals.press,
    undoRemove: waitingRemovals.keep,
  };
}
