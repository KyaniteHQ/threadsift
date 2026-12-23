import { useCallback, useEffect, useEffectEvent, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { lookUp } from "./item-reads.ts";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";

type Know = (item: Readonly<Item>) => void;

type Unanswered = Readonly<Record<"gone" | "failed", (visit: number) => void>>;

function missingFrom(list: ListState, id: number | null): number | null {
  const missing =
    list.status === "ready" && id !== null && !list.known.some((item) => item.id === id);

  return missing ? id : null;
}

function useItemRead(id: number | null, visit: number, know: Know, unanswered: Unanswered) {
  const settle = useEffectEvent((found: Awaited<ReturnType<typeof lookUp>>, asked: number) => {
    if (found === "gone" || found === "failed") unanswered[found](asked);
    else know(found);
  });

  useEffect(() => {
    if (id === null) return NOTHING;

    const controller = new AbortController();

    const find = async (): Promise<void> => {
      const found = await lookUp(id, controller.signal);

      if (!controller.signal.aborted) settle(found, visit);
    };

    void find();

    return () => {
      controller.abort();
    };
  }, [id, visit]);
}

export function useLookup(list: ListState, { openId, visit, gone }: Route, know: Know) {
  const [failedFor, setFailedFor] = useState<number | null>(null);
  const missing = missingFrom(list, openId);
  const lookupFailed = missing !== null && missing === failedFor;

  useItemRead(lookupFailed ? null : missing, visit, know, {
    gone,
    failed: () => {
      setFailedFor(openId);
    },
  });

  if (failedFor !== null && openId !== failedFor) setFailedFor(null);

  const lookAgain = useCallback(() => {
    setFailedFor(null);
  }, []);

  return { lookupFailed, lookAgain };
}

export function useSharedRead(list: ListState, { arrival, visit, deliver }: Route, know: Know) {
  const [failedIn, setFailedIn] = useState<number | null>(null);
  const missing = missingFrom(list, arrival?.kind === "saved" ? arrival.id : null);

  useItemRead(failedIn === visit ? null : missing, visit, know, {
    gone: deliver,
    failed: setFailedIn,
  });
}
