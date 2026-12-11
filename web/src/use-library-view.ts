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
import { useReaderSide } from "./use-reader-side.ts";
import type { ReaderSide } from "./use-reader-side.ts";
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

export interface LibraryContentProps {
  readonly look: Look;
  readonly route: Route;
  readonly arrived: boolean;
  readonly library: LibraryView["library"];
}

function useScrollOnSort(
  sort: Look["settings"]["sort"],
  pane: RefObject<HTMLElement | null>,
): void {
  const shown = useRef(sort);

  useEffect(() => {
    if (shown.current === sort) return;

    shown.current = sort;

    if (pane.current !== null) scrollToTop(pane.current);
  }, [pane, sort]);
}

export function useLibraryView(props: LibraryContentProps): LibraryView {
  const { look, route, arrived, library } = props;
  const listPane = useRef<HTMLElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useScrollOnSort(look.settings.sort, listPane);
  const { list, clear } = library;
  const actions = useListActions(list, library, listPane, route);
  const { held, reveal } = useStaleSelection(list, route.openId, look.reader === "pane");
  const openItem = held ? null : (list.known.find((item) => item.id === route.openId) ?? null);
  const covered = look.reader !== "pane" && openItem !== null;

  const focusSearch = useCallback(() => {
    searchField.current?.focus();
  }, []);

  const side = useReaderSide({
    list,
    look,
    route,
    writes: library,
    attend: actions.attend,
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
  const { noItems } = useLibraryDatabase();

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
    empty: counts === null ? !arrived && noItems : counts.total === 0,
    counts,
  };
}
