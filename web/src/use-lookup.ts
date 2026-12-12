import { useCallback, useEffect, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { lookUp } from "./item-reads.ts";
import type { ListState } from "./list-state.ts";
import { LIBRARY_PATH } from "./routing.ts";
import type { Route } from "./routing.ts";

export function useLookup(
  list: ListState,
  { openId, replace }: Route,
  know: (item: Readonly<Item>) => void,
) {
  const [failedFor, setFailedFor] = useState<number | null>(null);

  const missing =
    list.status === "ready" && openId !== null && !list.known.some((item) => item.id === openId);

  const lookingUp = missing && openId !== failedFor;

  useEffect(() => {
    if (!lookingUp || openId === null) return NOTHING;

    const controller = new AbortController();

    const find = async (): Promise<void> => {
      const found = await lookUp(openId, controller.signal);

      if (controller.signal.aborted) return;

      if (found === "gone") replace(LIBRARY_PATH);
      else if (found === "failed") setFailedFor(openId);
      else know(found);
    };

    void find();

    return () => {
      controller.abort();
    };
  }, [know, lookingUp, openId, replace]);

  if (failedFor !== null && openId !== failedFor) setFailedFor(null);

  const lookupFailed = missing && openId === failedFor;

  const lookAgain = useCallback(() => {
    setFailedFor(null);
  }, []);

  return { lookupFailed, lookAgain };
}
