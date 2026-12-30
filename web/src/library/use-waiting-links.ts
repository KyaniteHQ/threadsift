import { useCallback, useState } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingLinks } from "../../../src/core/contract/waiting-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { usePolling } from "../base/use-polling.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { deleteWaitingLink, fetchWaitingLinks } from "../store/waiting-api.ts";
import { useOwnerRead } from "./use-owner-read.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const NOT_REMOVED_KEY = "waiting-link-not-removed";

interface WaitingRead extends WaitingLinks {
  readonly readAt: number;
  readonly failed: boolean;
}

const NONE: WaitingRead = { links: [], services: [], readAt: 0, failed: false };

function useWaitingRead(reloadList: () => void) {
  const [read, setRead] = useState(NONE);
  const { links, services } = read;

  const show = useCallback((found: WaitingLinks | "failed") => {
    setRead((current) =>
      found === "failed"
        ? { ...current, failed: true }
        : { ...found, readAt: Date.now(), failed: false },
    );
  }, []);

  const { load, reload } = useOwnerRead(fetchWaitingLinks, show);

  usePolling(
    services.length > 0 || links.some(({ nextTryAt }) => nextTryAt !== null),
    async () => {
      const found = await load();

      if (found === "failed") return;

      const waits = new Set(found.links.map(({ url }) => url));

      if (links.some(({ url }) => !waits.has(url))) reloadList();
    },
    MINUTE_MS,
  );

  return { ...read, reload };
}

export function useWaitingLinks(reloadList: () => void) {
  const database = useLoadedDatabase();
  const { reload, ...read } = useWaitingRead(reloadList);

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

  return { ...read, reload, remove };
}
