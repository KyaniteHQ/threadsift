import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { DismissNotice } from "../../../src/core/contract/notice-contract.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { usePolling } from "../base/use-polling.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import { deleteWaitingLink, dismissNotice } from "../store/waiting-api.ts";
import { NOTICE_TEXT } from "./notice-text.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const NOT_DISMISSED_KEY = "notice-not-dismissed";

const QUIET_POLL_MS = 10 * MINUTE_MS;

const NOT_REMOVED_KEY = "waiting-link-not-removed";

const NONE: WaitingLinks = { links: [], services: [], notices: [] };

export function useWaitingLinks() {
  const database = useLoadedDatabase();
  const client = useQueryClient();
  const { items } = useLibraryStore();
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

  const dismiss = useCallback(
    async (notice: DismissNotice) => {
      try {
        await dismissNotice(notice);
      } catch {
        MESSAGES.showLast(NOT_DISMISSED_KEY, { text: NOTICE_TEXT.notDismissed });
      }

      await refetch();
    },
    [refetch],
  );

  return {
    ...data,
    dismiss,
    readAt: dataUpdatedAt,
    failed: read.isFetched && !read.isSuccess,
    reload,
    remove,
  };
}
