import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { Shelf } from "../../../src/core/contract/shelf-contract.ts";
import { useAfter } from "../base/use-form.ts";
import { useVisibleAgain } from "../base/use-polling.ts";
import { drawnShelf, visibleShelf } from "./drawn-shelf.ts";
import { useLibraryStore } from "./library-store.ts";
import type { ListState } from "./list-state.ts";
import { shelvedIds } from "./shelf.ts";
import type { ShownShelf } from "./shelf.ts";
import { useHidden } from "./use-hidden.ts";

const FIRST_WAIT_MS = 1000;

function useShown<Part>(partOf: (shown: ShownShelf) => Part): Part {
  const { shelf } = useLibraryStore();

  return useSyncExternalStore(shelf.subscribe, () => partOf(shelf.shown()));
}

function useVisibleShelf(): Shelf | null {
  const shelf = useShown((shown) => shown.shelf);
  const hidden = useHidden();

  return useMemo(() => visibleShelf(shelf, hidden), [hidden, shelf]);
}

export function useShelf(): Pick<ShownShelf, "shelf" | "another"> {
  return { shelf: useVisibleShelf(), another: useShown((shown) => shown.another) };
}

export function useShelfReads(covered: boolean): void {
  const { shelf } = useLibraryStore();
  const was = useRef<boolean | null>(null);

  useEffect(() => {
    if (was.current === null || (was.current && !covered)) shelf.read();

    was.current = covered;
  }, [covered, shelf]);

  useVisibleAgain(shelf.read);
}

function useWaited(waits: boolean): boolean {
  const [waited, setWaited] = useState(false);
  const end = useCallback(() => {
    setWaited(true);
  }, []);

  useAfter(waits, FIRST_WAIT_MS, end);

  return waited;
}

export function useShelvedList(list: ListState, covered: boolean): ListState {
  const shelf = useVisibleShelf();
  const settled = useShown((shown) => shown.settled);
  const waited = useWaited(!settled);
  const holds = !settled && !waited && !covered;
  const shelved = useMemo(() => shelvedIds(shelf), [shelf]);

  return useMemo(() => {
    if (list.status !== "ready") return list;

    if (holds) return { status: "loading", known: list.known };

    return list.filters.view === "to-read" && drawnShelf(list, shelf) !== null
      ? { ...list, undrawn: [...list.undrawn, ...shelved] }
      : list;
  }, [holds, list, shelf, shelved]);
}
