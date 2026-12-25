import { coverTextOf } from "../../../src/core/contract/cover-text.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";
import type { Shelf, ShelfItem } from "../../../src/core/contract/shelf-contract.ts";
import { isFiltered } from "../base/filters.ts";
import type { Hidden } from "./deletions.ts";
import { knownRow } from "./list-state.ts";
import type { Ready } from "./list-state.ts";
import { shelvedIds } from "./shelf.ts";

export function visibleShelf(shelf: Shelf | null, hidden: Hidden): Shelf | null {
  if (shelf === null || shelvedIds(shelf).every((id) => !hidden.has(id))) return shelf;

  const shown = (item: ShelfItem | null) => (item === null || hidden.has(item.id) ? null : item);

  return {
    ...shelf,
    reading: shown(shelf.reading),
    newToday: shelf.newToday.filter(({ id }) => !hidden.has(id)),
    older: shown(shelf.older),
  };
}

export function drawnShelf(list: Ready, shelf: Shelf | null): Shelf | null {
  const draws = shelvedIds(shelf).length > 0 && list.counts.total > 0 && !isFiltered(list.filters);

  return draws ? shelf : null;
}

type ShelfFace = Readonly<
  Pick<ShelfItem, "summary" | "digestTopicColor" | "image" | "cover"> & { title: string }
>;

export function shelfFace(list: Ready, item: ShelfItem): ShelfFace {
  const copy = knownRow(list, item.id);
  const newest =
    copy !== undefined && copy.revision > item.revision
      ? { ...copy, title: copy.shownTitle, cover: coverTextOf(copy) }
      : item;
  const { title, normalizedUrl, summary, digestTopicColor, image, cover } = newest;

  return { title: title ?? shownUrl(normalizedUrl), summary, digestTopicColor, image, cover };
}
