import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { usePolling } from "../base/use-polling.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import { deleteWaitingLink } from "../store/waiting-api.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const NOT_REMOVED_KEY = "waiting-link-not-removed";

const NONE: WaitingLinks = { links: [], services: [] };

export function useWaitingLinks() {
  const database = useLoadedDatabase();
  const client = useQueryClient();
  const { items } = useLibraryStore();
  const enabled = !useVisitor();
  const read = useQuery({ ...WAITING, enabled });
  const { data = NONE, dataUpdatedAt, refetch } = read;
  const { links, services } = data;

  usePolling(
    services.length > 0 || links.some(({ nextTryAt }) => nextTryAt !== null),
    async () => {
      void refetch();

      const own = client
        .getQueryCache()
        .find<WaitingLinks>({ queryKey: WAITING.queryKey })?.promise;
      const found = (await own) ?? data;
      const waits = new Set(found.links.map(({ url }) => url));

      if (links.some(({ url }) => !waits.has(url))) items.reload();
    },
    MINUTE_MS,
  );

  const reload = useCallback(() => {
    readAgain(client, WAITING.queryKey);
  }, [client]);

  const remove = useCallback(
    async (url: string) => {
      try {
        await deleteWaitingLink(url, database);
      } catch {
        MESSAGES.showLast(NOT_REMOVED_KEY, {
          text: WAITING_LINKS.notRemoved,
          title: shownUrl(url),
        });
      }

      reload();
    },
    [database, reload],
  );

  return {
    ...data,
    readAt: dataUpdatedAt,
    failed: read.isFetched && !read.isSuccess,
    reload,
    remove,
  };
}
