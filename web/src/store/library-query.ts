import { useMemo } from "react";

import { listedBy, queryOf } from "../base/filters.ts";
import { useFilters } from "./use-filters.ts";

export function useLibraryQuery() {
  const { filters: chosen, searchText, search } = useFilters();
  const filters = useMemo(() => listedBy(chosen), [chosen]);

  return { chosen, searchText, search, filters, query: queryOf(filters) };
}
