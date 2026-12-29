import { useSyncExternalStore } from "react";

import type { Hidden } from "./deletions.ts";
import { useLibraryStore } from "./library-store.ts";

export function useHidden(): Hidden {
  const { deletions } = useLibraryStore();

  return useSyncExternalStore(deletions.subscribe, deletions.hidden);
}
