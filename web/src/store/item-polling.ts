import { useQueries } from "@tanstack/react-query";
import { useState } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { fetchItem } from "./api.ts";
import type { ItemRead } from "./api.ts";
import { useLibraryStore } from "./library-store.ts";
import { statusQuery } from "./queries.ts";

const MAX_CONCURRENT_READS = 4;

function limited(places: number) {
  const waiting: Array<() => void> = [];
  let free = places;

  return async <Result>(run: () => Promise<Result>): Promise<Result> => {
    if (free === 0) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    } else free -= 1;

    try {
      return await run();
    } finally {
      const next = waiting.shift();

      if (next === undefined) free += 1;
      else next();
    }
  };
}

export function useItemPolling(items: ReadonlyArray<Item>): void {
  const store = useLibraryStore();
  const [inTurn] = useState(() => limited(MAX_CONCURRENT_READS));

  const read = (id: number, signal: AbortSignal): Promise<ItemRead> =>
    inTurn(async () => {
      signal.throwIfAborted();
      if (document.hidden) throw new Error("the tab is hidden");

      const askedAt = performance.now();
      const found = await fetchItem(id, signal);

      signal.throwIfAborted();

      if (found === "gone") store.forget(id);
      else store.items.take(found, askedAt);

      return found;
    });

  useQueries({
    queries: items.flatMap(({ id, status }) =>
      status === "processing" ? [statusQuery(id, read)] : [],
    ),
    combine: NOTHING,
  });
}
