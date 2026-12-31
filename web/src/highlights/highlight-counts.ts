import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import type { Hidden } from "../store/deletions.ts";

export function withoutHidden<List extends Pick<HighlightsList, "entries" | "counts">>(
  list: Readonly<List>,
  hidden: Hidden,
): List {
  const { counts } = list;
  const left = list.entries.filter(({ item }) => hidden.has(item.id));
  const highlights = left.filter(({ kind }) => kind === "highlight").length;

  return {
    ...list,
    entries: list.entries.filter(({ item }) => !hidden.has(item.id)),
    counts: {
      ...counts,
      total: counts.total - left.length,
      highlights: counts.highlights - highlights,
      notes: counts.notes - (left.length - highlights),
      sources: counts.sources.map(({ key, count }) => ({
        key,
        count: count - left.filter(({ item }) => item.source === key).length,
      })),
    },
  };
}
