import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Route } from "../base/routing.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { useListActions } from "../frame/use-list-actions.ts";
import { useReaderControls } from "../frame/use-reader-controls.ts";
import type { ReaderState } from "../frame/use-reader-controls.ts";
import type { Look } from "../look/look.ts";
import type { useLibrary } from "../store/library.ts";
import { countsOf } from "../store/list-state.ts";
import { useOpenItem } from "../store/use-open-item.ts";

export interface LibraryView {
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

export interface SearchKey {
  readonly wanted: boolean;
  readonly reached: () => void;
}

export interface LibraryContentProps {
  readonly look: Look;
  readonly route: Route;
  readonly arrived: boolean;
  readonly library: LibraryView["library"];
  readonly searchKey: SearchKey;
}

function useSearchFocus(
  { wanted, reached }: SearchKey,
  covered: boolean,
  field: RefObject<HTMLInputElement | null>,
): void {
  useEffect(() => {
    if (!wanted || covered) return;

    field.current?.focus();
    field.current?.select();
    reached();
  }, [covered, field, reached, wanted]);
}

export function useLibraryView(props: LibraryContentProps): LibraryView {
  const { route, arrived, library, searchKey } = props;
  const listPane = useRef<HTMLElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const covered = route.openId !== null;
  const { list, clear } = library;
  const actions = useListActions(list, library, listPane, route);
  const openItem = useOpenItem(list, route.openId);
  const reader = useReaderControls({
    list,
    query: library.query,
    route,
    writes: library,
    attend: actions.attend,
    pane: listPane,
    focusTaken: searchKey.wanted,
  });

  useSearchFocus(searchKey, covered, searchField);

  const clearAll = useCallback(() => {
    clear();
    searchField.current?.focus();
  }, [clear]);
  const counts = countsOf(list);
  const { noItems } = useLibraryDatabase();

  return {
    listPane,
    searchField,
    library,
    actions,
    reader,
    clearAll,
    openItem,
    covered,
    empty: list.status !== "failed" && (counts === null ? !arrived && noItems : counts.total === 0),
    counts,
  };
}
