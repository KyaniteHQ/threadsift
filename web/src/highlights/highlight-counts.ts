import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { Hidden } from "../store/deletions.ts";

export function countsWithout(
  { entries, counts }: Readonly<Pick<HighlightsList, "entries" | "counts">>,
  hidden: Hidden,
): HighlightsList["counts"] {
  const left = entries.filter(({ item }) => hidden.has(item.id));
  const highlights = left.filter(({ kind }) => kind === "highlight").length;

  return left.length === 0
    ? counts
    : {
        ...counts,
        total: counts.total - left.length,
        highlights: counts.highlights - highlights,
        notes: counts.notes - (left.length - highlights),
        sources: counts.sources.map(({ key, count }) => ({
          key,
          count: count - left.filter(({ item }) => item.source === key).length,
        })),
      };
}
