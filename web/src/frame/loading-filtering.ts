import { SOURCES } from "../../../src/core/contract/item-contract.ts";
import type { Filtering } from "./Filters.tsx";

const COUNTS = { sources: SOURCES.map((key) => ({ key, count: 1 })), topics: [], tags: [] };

export function loadingFiltering({
  filters,
  choose,
  clearChosen,
}: Readonly<Pick<Filtering, "filters" | "choose" | "clearChosen">>): Filtering {
  return {
    counts: COUNTS,
    filters,
    searching: false,
    choose,
    clearChosen,
    hasRows: false,
    loading: true,
  };
}
