import { useMemo, useSyncExternalStore } from "react";

import type { Hidden } from "./deletions.ts";
import { useLibraryStore } from "./library-store.ts";

export function useHidden(): Hidden {
  const { deletions } = useLibraryStore();

  return useSyncExternalStore(deletions.subscribe, deletions.hidden);
}

export function useShownRows<Row>(
  rows: ReadonlyArray<Row>,
  itemsOf: (row: Row) => ReadonlyArray<number>,
): ReadonlyArray<Row> {
  const hidden = useHidden();

  return useMemo(
    () => rows.filter((row) => !itemsOf(row).some((id) => hidden.has(id))),
    [hidden, itemsOf, rows],
  );
}
