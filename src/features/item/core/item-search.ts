import type { SearchPlace, SearchReport } from "../../../core/contract/search-contract.ts";
import { searchPiece } from "../../../core/contract/search-marks.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { countQueries, filterCounts, itemConditions } from "./item-filters.ts";
import type { ItemFilters } from "./item-filters.ts";
import { closeWords, heldWords } from "./search-near.ts";
import { PART_FACTS } from "./search-part-facts.ts";
import { everyWord, matching, rankedItems } from "./search-rank.ts";
import type { Wanted } from "./search-rank.ts";

const MARKDOWN_AROUND = { before: 300, after: 600 };

function searchQueries(db: Database, filters: Readonly<ItemFilters>, wanted: Wanted) {
  return [
    rankedItems(db, wanted, itemConditions(filters)),
    ...countQueries(db, { ...filters, match: matching(wanted) }),
  ] as const;
}

type RankedRow = Awaited<ReturnType<typeof rankedItems>>[number];

function placeText(
  { kind, body }: RankedRow["ranked"],
  words: ReadonlyArray<string>,
): string | null {
  if (body === null) return null;
  if (PART_FACTS[kind].markdown !== true) return searchPiece(body, words);

  const source = searchPiece(body, words, MARKDOWN_AROUND);

  return source === null ? null : searchPiece(projectText(source), words);
}

function answered(
  rows: ReadonlyArray<RankedRow>,
  counts: Parameters<typeof filterCounts>[0],
  { words }: Wanted,
  close: boolean,
) {
  const search: SearchReport = {
    close,
    words,
    places: rows.map(({ id, ranked }): SearchPlace => ({
      id,
      kind: ranked.kind,
      text: placeText(ranked, words),
    })),
  };

  return {
    items: rows.map(({ ranked: _ranked, ...item }) => item),
    next: null,
    counts: filterCounts(counts),
    search,
  };
}

export async function searchItems(db: Database, filters: Readonly<ItemFilters>) {
  const { terms } = filters;
  const every = everyWord(terms);
  const [held, exact, ...exactCounts] = await db.batch([
    heldWords(db, terms),
    ...searchQueries(db, filters, every),
  ]);
  const near = exact.length === 0 ? await closeWords(db, terms, held) : null;

  if (near !== null) {
    const [close, ...closeCounts] = await db.batch(searchQueries(db, filters, near));

    if (close.length > 0) return answered(close, closeCounts, near, true);
  }

  return answered(exact, exactCounts, every, false);
}
