import { exactText } from "../../../core/contract/exact-quotes.ts";
import { postMarkdown } from "../../../core/contract/pasted-text-contract.ts";
import { searchPiece } from "../../../core/contract/search-marks.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { libraryName, libraryRead } from "../../../core/library-hold/library-identity.ts";
import { firstHighlightLine } from "./cover-excerpt.ts";
import { countQueries, filterCounts, itemConditions } from "./item-filters.ts";
import type { ItemFilters } from "./item-filters.ts";
import { listItems } from "./item-selection.ts";
import type { ItemPlace } from "./item-selection.ts";
import { closeWords, heldWords } from "./search-near.ts";
import { PART_FACTS } from "./search-part-facts.ts";
import { everyWord, matchedItems, rankedItems } from "./search-rank.ts";
import type { Wanted } from "./search-rank.ts";
import { shownBodies } from "./search-shown.ts";
import { shownQuotes } from "./shown-quotes.ts";
import type { Quote, ShownQuotes } from "./shown-quotes.ts";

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
  { kind, body, highlightId }: RankedRow["ranked"],
  from: RankedRow["source"],
  words: ReadonlyArray<string>,
  quotes: ShownQuotes["byHighlight"],
): string | null {
  if (body === null) return null;
  if (PART_FACTS[kind].markdown !== true) {
    const shown = highlightId === null ? body : highlightBody(body, quotes.get(highlightId));

    return searchPiece(shown, words) ?? searchPiece(body, words);
  }

  const isPost = kind === "post-text";
  const [shown = body] = isPost ? shownBodies(from, body, [body]) : [body];
  const piece = searchPiece(shown, words, MARKDOWN_AROUND);

  return piece === null ? null : searchPiece(textShown(kind, from, piece), words);
}

function highlightBody(body: string, quote: Quote | undefined): string {
  return quote !== undefined && body.startsWith(quote.saved)
    ? quote.shown + body.slice(quote.saved.length)
    : body;
}

interface Listed {
  readonly id: number;
  highlightLine: string | null;
}

async function exactLines(
  db: Database,
  rows: ReadonlyArray<Listed>,
  highlights: Parameters<typeof shownQuotes>[1]["highlights"],
) {
  const { byHighlight, newestOfItem } = await shownQuotes(db, {
    highlights,
    newestOfItems: rows.map(({ id, highlightLine }) => ({ id, text: highlightLine })),
  });

  for (const row of rows) {
    const shown = newestOfItem.get(row.id);

    if (shown !== undefined) row.highlightLine = firstHighlightLine(shown);
  }

  return byHighlight;
}

async function answered(
  db: Database,
  library: string,
  rows: ReadonlyArray<RankedRow>,
  counts: Parameters<typeof filterCounts>[0],
  { words }: Wanted,
  close: boolean,
) {
  const quotes = await exactLines(
    db,
    rows,
    rows.flatMap(({ ranked: { highlightId, body } }) =>
      highlightId === null ? [] : [{ id: highlightId, text: body }],
    ),
  );

  return {
    library,
    items: rows.map(({ ranked, ...item }) => ({
      ...item,
      match: { kind: ranked.kind, text: placeText(ranked, item.source, words, quotes) },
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

  if (terms.length === 0) {
    const listed = await listItems(db, filters, place);

    await exactLines(db, listed.items, []);

    return listed;
  }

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

    if (close.length > 0) return answered(db, library, close, closeCounts, near, true);
  }

  return answered(db, library, exact, exactCounts, every, false);
}
