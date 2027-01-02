import { exactText } from "../../../core/contract/exact-quotes.ts";
import { postMarkdown } from "../../../core/contract/pasted-text-contract.ts";
import { searchPiece } from "../../../core/contract/search-marks.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { libraryName, libraryRead } from "../../../core/library-hold/library-identity.ts";
import { countQueries, filterCounts, itemConditions } from "./item-filters.ts";
import type { ItemFilters } from "./item-filters.ts";
import { listItems } from "./item-selection.ts";
import type { ItemPlace } from "./item-selection.ts";
import { closeWords, heldWords } from "./search-near.ts";
import { PART_FACTS } from "./search-part-facts.ts";
import { everyWord, matchedItems, rankedItems } from "./search-rank.ts";
import type { Wanted } from "./search-rank.ts";
import { shownBodies } from "./search-shown.ts";

const MARKDOWN_AROUND = { before: 300, after: 600 };

function searchQueries(db: Database, filters: Readonly<ItemFilters>, wanted: Wanted) {
  return [
    rankedItems(db, wanted, itemConditions(filters)),
    ...countQueries(db, filters, matchedItems(wanted)),
  ] as const;
}

type RankedRow = Awaited<ReturnType<typeof rankedItems>>[number];

function textShown(
  kind: RankedRow["ranked"]["kind"],
  source: RankedRow["source"],
  piece: string,
): string {
  if (kind === "comment") return exactText(piece);
  if (kind !== "post-text") return projectText(piece);

  return source === "x" ? projectText(piece) : exactText(postMarkdown(source, piece));
}

function placeText(
  { kind, body }: RankedRow["ranked"],
  from: RankedRow["source"],
  words: ReadonlyArray<string>,
): string | null {
  if (body === null) return null;
  if (PART_FACTS[kind].markdown !== true) return searchPiece(body, words);

  const isPost = kind === "post-text";
  const [shown = body] = isPost ? shownBodies(from, body, [body]) : [body];
  const piece = searchPiece(shown, words, MARKDOWN_AROUND);

  return piece === null ? null : searchPiece(textShown(kind, from, piece), words);
}

function answered(
  library: string,
  rows: ReadonlyArray<RankedRow>,
  counts: Parameters<typeof filterCounts>[0],
  { words }: Wanted,
  close: boolean,
) {
  return {
    library,
    items: rows.map(({ ranked, ...item }) => ({
      ...item,
      match: { kind: ranked.kind, text: placeText(ranked, item.source, words) },
    })),
    next: null,
    counts: filterCounts(counts),
    search: { close, words },
  };
}

export async function foundItems(
  db: Database,
  filters: Readonly<ItemFilters>,
  place: Readonly<ItemPlace>,
) {
  const { terms } = filters;

  if (terms.length === 0) return listItems(db, filters, place);

  const every = everyWord(terms);
  const [identity, held, exact, ...exactCounts] = await db.batch([
    libraryRead(db),
    heldWords(db, terms),
    ...searchQueries(db, filters, every),
  ]);
  const library = libraryName(identity);
  const near = exact.length === 0 ? await closeWords(db, terms, held) : null;

  if (near !== null) {
    const [close, ...closeCounts] = await db.batch(searchQueries(db, filters, near));

    if (close.length > 0) return answered(library, close, closeCounts, near, true);
  }

  return answered(library, exact, exactCounts, every, false);
}
