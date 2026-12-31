import { useRef } from "react";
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
  readonly library: Readonly<ReturnType<typeof useLibrary>>;
  readonly actions: Readonly<ReturnType<typeof useListActions>>;
  readonly reader: ReaderState;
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

export function useLibraryView(props: LibraryContentProps): LibraryView {
  const { route, arrived, library } = props;
  const listPane = useRef<HTMLElement>(null);
  const covered = route.openId !== null;
  const { list } = library;
  const actions = useListActions(list, library, listPane, route);
  const openItem = useOpenItem(list, route.openId);
  const reader = useReaderControls({
    list,
    route,
    attend: actions.attend,
    pane: listPane,
  });

  const counts = countsOf(list);
  const { noItems } = useLibraryDatabase();

  return {
    listPane,
    library,
    actions,
    reader,
    openItem,
    covered,
    empty: list.status !== "failed" && (counts === null ? !arrived && noItems : counts.total === 0),
    counts,
  };
}
