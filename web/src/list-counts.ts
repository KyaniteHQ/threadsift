import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { Filters } from "./filters.ts";

export function countedWith(
  counts: Readonly<FilterCounts>,
  before: Readonly<Item>,
  after: Readonly<Item>,
): FilterCounts {
  return {
    ...counts,
    sources: counts.sources.map((row) => ({
      ...row,
      count: row.count + (row.key === after.source ? 1 : 0) - (row.key === before.source ? 1 : 0),
    })),
  };
}

export function matchedCount(
  { sources }: Readonly<Pick<FilterCounts, "sources">>,
  { source }: Readonly<Pick<Filters, "source">>,
): number {
  return sources
    .filter(({ key }) => source === null || key === source)
    .reduce((sum, { count }) => sum + count, 0);
}
