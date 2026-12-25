import { useMemo } from "react";

import { isSearching } from "../base/filters.ts";
import type { Filtering } from "../frame/Filters.tsx";
import { answeredFilters, hasRows } from "../store/list-state.ts";
import type { LibraryView } from "./use-library-view.ts";

export function useFiltering({ library, counts }: LibraryView): Filtering | null {
  const { list, filters, choose, clearChosen } = library;
  const searching = isSearching(answeredFilters(list, filters));
  const rows = hasRows(list);

  return useMemo(
    () =>
      counts === null || counts.total === 0
        ? null
        : { counts, filters, searching, choose, clearChosen, hasRows: rows, loading: false },
    [choose, clearChosen, counts, filters, rows, searching],
  );
}
