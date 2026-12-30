import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { Filters } from "../base/filters.ts";

export function matchedCount(
  { sources }: Readonly<Pick<FilterCounts, "sources">>,
  { source }: Readonly<Pick<Filters, "source">>,
): number {
  return sources
    .filter(({ key }) => source === null || key === source)
    .reduce((sum, { count }) => sum + count, 0);
}
