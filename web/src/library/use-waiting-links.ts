import { useCallback, useEffect, useState } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import type { WaitingLink } from "../../../src/core/contract/waiting-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { usePolling, useVisibleAgain } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import type { SaveTarget } from "../store/api.ts";
import { UNDO_LABEL } from "../store/delete-text.ts";
import { deleteWaitingLink, fetchWaitingLinks } from "../store/waiting-api.ts";
import { WAITING_LINKS } from "./waiting-text.ts";

const REMOVED_KEY = "waiting-link-removed";

const NONE: Readonly<{ links: ReadonlyArray<WaitingLink>; readAt: number }> = {
  links: [],
  readAt: 0,
};

function useWaitingRead(reloadList: () => void) {
  const isOwner = !useVisitor();
  const ticket = useTicket();
  const [read, setRead] = useState(NONE);
  const { links } = read;

  const load = useCallback(async () => {
    const signal = ticket.take();
    const found = await fetchWaitingLinks(signal).catch(() => null);

    return signal.aborted ? null : found;
  }, [ticket]);

  const show = useCallback((found: ReadonlyArray<WaitingLink> | null) => {
    if (found !== null) setRead({ links: found, readAt: Date.now() });
  }, []);

  const reload = useCallback(() => {
    if (isOwner) void load().then(show);
  }, [isOwner, load, show]);

  useEffect(reload, [reload]);
  useVisibleAgain(reload);

  usePolling(
    links.some(({ nextTryAt }) => nextTryAt !== null),
    async () => {
      const found = await load();
      const waits = new Set(found?.map(({ url }) => url));

      show(found);

      if (found !== null && links.some(({ url }) => !waits.has(url))) reloadList();
    },
    MINUTE_MS,
  );

  return { ...read, reload };
}

export function useWaitingLinks(reloadList: () => void, enqueue: (target: SaveTarget) => void) {
  const database = useLoadedDatabase();
  const { links, readAt, reload } = useWaitingRead(reloadList);

  const remove = useCallback(
    async (url: string) => {
      const title = shownUrl(url);

      try {
        await deleteWaitingLink(url, database);

        MESSAGES.showLast(REMOVED_KEY, {
          text: WAITING_LINKS.removed,
          title,
          action: {
            label: UNDO_LABEL,
            run: () => {
              enqueue({ kind: "paste", url });
            },
            onEscape: true,
          },
        });
      } catch {
        MESSAGES.showLast(REMOVED_KEY, { text: WAITING_LINKS.notRemoved, title });
      }

      reload();
    },
    [database, enqueue, reload],
  );

  return { links, readAt, reload, remove };
}
