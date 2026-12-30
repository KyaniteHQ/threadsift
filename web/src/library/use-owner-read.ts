import { useCallback, useEffect } from "react";

import { useVisibleAgain } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import { useVisitor } from "../data/database-context.ts";

export function useOwnerRead<Found>(
  fetchFound: (signal: AbortSignal) => Promise<Found>,
  show: (found: Found | "failed") => void,
) {
  const isOwner = !useVisitor();
  const ticket = useTicket();

  const load = useCallback(async () => {
    const signal = ticket.take();
    const found = await fetchFound(signal).catch(() => "failed" as const);

    if (signal.aborted) return "failed";

    show(found);

    return found;
  }, [fetchFound, show, ticket]);

  const reload = useCallback(() => {
    if (isOwner) void load();
  }, [isOwner, load]);

  useEffect(reload, [reload]);
  useVisibleAgain(reload);

  return { load, reload, ticket };
}
