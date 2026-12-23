import { shownUrl } from "../../src/core/contract/link-place.ts";
import { UNTITLED } from "../../src/core/contract/reader-text.ts";
import type { Shelf, ShelfItem } from "../../src/core/contract/shelf-contract.ts";
import type { Hidden } from "./deletions.ts";
import { isFiltered } from "./filters.ts";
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

type Texts = Readonly<{ title: string; summary: string | null }>;

export function shelfTexts(list: Ready, { id, title, summary, revision }: ShelfItem): Texts {
  const copy = knownRow(list, id);

  return copy === undefined || copy.revision < revision
    ? { title: title ?? UNTITLED, summary }
    : { title: copy.shownTitle ?? shownUrl(copy.normalizedUrl), summary: copy.summary };
}
