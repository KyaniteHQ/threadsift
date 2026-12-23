import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { useLibraryDatabase } from "./database-context.ts";
import type { useLibrary } from "./library.ts";
import { countsOf } from "./list-state.ts";
import { scrollToTop } from "./reveal.ts";
import type { Route } from "./routing.ts";
import { useListActions } from "./use-list-actions.ts";
import { useOpenItem } from "./use-open-item.ts";
import { useReaderControls } from "./use-reader-controls.ts";
import type { ReaderState } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

export interface LibraryView {
  readonly root: RefObject<HTMLDivElement | null>;
  readonly listPane: RefObject<HTMLElement | null>;
  readonly searchField: RefObject<HTMLInputElement | null>;
  readonly library: Readonly<ReturnType<typeof useLibrary>>;
  readonly actions: Readonly<ReturnType<typeof useListActions>>;
  readonly reader: ReaderState;
  readonly clearAll: () => void;
  readonly openItem: Item | null;
  readonly covered: boolean;
  readonly empty: boolean;
  readonly counts: FilterCounts | null;
}

export interface LibraryContentProps {
  readonly look: Look;
  readonly route: Route;
  readonly arrived: boolean;
  readonly library: LibraryView["library"];
}

function useScrollOnSort(
  sort: Look["settings"]["sort"],
  pane: RefObject<HTMLElement | null>,
  covered: boolean,
): void {
  const shown = useRef(sort);

  useEffect(() => {
    if (shown.current === sort) return;

    shown.current = sort;

    if (pane.current !== null && !covered) scrollToTop(pane.current);
  }, [covered, pane, sort]);
}

export function useLibraryView(props: LibraryContentProps): LibraryView {
  const { look, route, arrived, library } = props;
  const listPane = useRef<HTMLElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const covered = route.openId !== null;
  useScrollOnSort(look.settings.sort, listPane, covered);
  const { list, clear } = library;
  const actions = useListActions(list, library, listPane, route);
  const openItem = useOpenItem(list, route.openId);

  const reader = useReaderControls({
    list,
    look,
    route,
    writes: library,
    attend: actions.attend,
    pane: listPane,
  });

  const clearAll = useCallback(() => {
    clear();
    searchField.current?.focus();
  }, [clear]);
  const counts = countsOf(list);
  const { noItems } = useLibraryDatabase();

  return {
    root,
    listPane,
    searchField,
    library,
    actions,
    reader,
    clearAll,
    openItem,
    covered,
    empty: counts === null ? !arrived && noItems : counts.total === 0,
    counts,
  };
}
