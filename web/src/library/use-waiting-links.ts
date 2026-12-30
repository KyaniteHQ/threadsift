import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { WAITING, readAgain } from "../store/queries.ts";
import { deleteWaitingLink } from "../store/waiting-api.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const NOT_REMOVED_KEY = "waiting-link-not-removed";

const NONE: WaitingLinks = { links: [], services: [] };

function useLinkOpened({ links }: WaitingLinks, opened: () => void): void {
  const before = useRef(links);

  useEffect(() => {
    const waits = new Set(links.map(({ url }) => url));

    if (before.current.some(({ url }) => !waits.has(url))) opened();
    before.current = links;
  }, [links, opened]);
}

export function useWaitingLinks() {
  const database = useLoadedDatabase();
  const client = useQueryClient();
  const { items } = useLibraryStore();
  const enabled = !useVisitor();
  const { data = NONE, dataUpdatedAt, isError } = useQuery({ ...WAITING, enabled });

  useLinkOpened(data, items.reload);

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

  return { ...data, readAt: dataUpdatedAt, failed: isError, reload, remove };
}
