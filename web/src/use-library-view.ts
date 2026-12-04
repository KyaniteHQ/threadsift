import { type RefObject, useCallback, useEffect, useRef } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { useLibraryDatabase } from "./database-context.ts";
import { useLibrary } from "./library.ts";
import { countsOf } from "./list-state.ts";
import type { Route } from "./routing.ts";
import { useListActions } from "./use-list-actions.ts";
import { type ReaderSide, useReaderSide } from "./use-reader-side.ts";
import type { Look } from "./use-root.ts";
import { useStaleSelection } from "./use-stale-selection.ts";

export interface LibraryView {
  readonly root: RefObject<HTMLDivElement | null>;
  readonly listPane: RefObject<HTMLElement | null>;
  readonly searchField: RefObject<HTMLInputElement | null>;
  readonly library: Readonly<ReturnType<typeof useLibrary>>;
  readonly actions: Readonly<ReturnType<typeof useListActions>>;
  readonly side: ReaderSide;
  readonly clearAll: () => void;
  readonly openItem: Item | null;
  readonly covered: boolean;
  readonly empty: boolean;
  readonly counts: FilterCounts | null;
}

function useLibraryEmpty(counts: FilterCounts | null): boolean {
  const database = useLibraryDatabase();
  const empty = counts === null ? database.empty : counts.total === 0;
  useEffect(() => {
    if (empty !== database.empty) database.setEmpty(empty);
  }, [database, empty]);
  return empty;
}

export function useLibraryView(look: Look, route: Route): LibraryView {
  const listPane = useRef<HTMLElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const library = useLibrary();
  const { list, clear } = library;
  const actions = useListActions(list, library, listPane, route);
  const { held, reveal } = useStaleSelection(list, route.openId, look.reader === "pane");
  const openItem = held ? null : (list.known.find((item) => item.id === route.openId) ?? null);
  const covered = look.reader !== "pane" && openItem !== null;
  const attend = actions.attend;

  const focusSearch = useCallback(() => {
    searchField.current?.focus();
  }, []);

  const side = useReaderSide({
    list,
    look,
    route,
    writes: library,
    attend,
    root,
    focusSearch,
    covered,
    held,
    reveal,
  });

  const clearAll = useCallback(() => {
    clear();
    searchField.current?.focus();
  }, [clear]);

  const counts = countsOf(list);

  return {
    root,
    listPane,
    searchField,
    library,
    actions,
    side,
    clearAll,
    openItem,
    covered,
    empty: useLibraryEmpty(counts),
    counts,
  };
}
