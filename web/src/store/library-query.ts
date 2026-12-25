import { useMemo } from "react";

import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import { queryOf, viewOf } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { useVisitor } from "../data/database-context.ts";
import { useFilters } from "./use-filters.ts";

export function useLibraryQuery(sort: ItemSort) {
  const { filters: chosen, ...changes } = useFilters();
  const visitor = useVisitor();

  const filters = useMemo<ListQuery>(
    () => ({ ...chosen, view: visitor ? "all" : viewOf(chosen), sort }),
    [chosen, sort, visitor],
  );

  return { ...changes, chosen, filters, query: queryOf(filters) };
}
