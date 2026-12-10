import { groupedNumber } from "../../src/core/contract/format.ts";
import type { HighlightsList } from "../../src/core/contract/highlights-page-wire.ts";
import { filled } from "./filled.ts";
import { isFiltered, isSearching } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { matchedCount } from "./list-counts.ts";
import { plural } from "./plural.ts";

export const ITEM_HEAD = {
  one: "1 item, {unread} unread",
  many: "{total} items, {unread} unread",
  matching: "{shown} of {total} items",
  matchingText: "{shown} of {total} items matching “{text}”",
  matchingOne: "{shown} of 1 item",
  matchingTextOne: "{shown} of 1 item matching “{text}”",
} as const;

const HIGHLIGHTS_HEAD = {
  matching: "{shown} matching, {total} highlights and notes in the library",
  matchingText: "{shown} matching “{text}”, {total} highlights and notes in the library",
  matchingOne: "{shown} matching, 1 highlight or note in the library",
  matchingTextOne: "{shown} matching “{text}”, 1 highlight or note in the library",
} as const;

export const HIGHLIGHT_KINDS = {
  highlight: { one: "1 highlight", many: "{count} highlights" },
  note: { one: "1 note", many: "{count} notes" },
} as const;

type HeadWords = Readonly<Record<keyof typeof ITEM_HEAD, string>>;

type MatchWords = Pick<HeadWords, "matching" | "matchingText" | "matchingOne" | "matchingTextOne">;

function matchTemplate(words: MatchWords, total: number, text: string): string {
  if (total === 1) return text === "" ? words.matchingOne : words.matchingTextOne;

  return text === "" ? words.matching : words.matchingText;
}

function matchLabel(
  words: MatchWords,
  counts: Readonly<{ total: number; shown: number }>,
  text: string,
): string {
  const values = {
    total: groupedNumber(counts.total),
    shown: groupedNumber(counts.shown),
    text,
  };

  return filled(matchTemplate(words, counts.total, text), values);
}

export function headLabel(
  words: HeadWords,
  counts: Readonly<{ total: number; shown: number | null; unread?: number }>,
  text: string,
): string {
  const { total, shown, unread = 0 } = counts;

  if (shown !== null) return matchLabel(words, { total, shown }, text);

  return filled(total === 1 ? words.one : words.many, {
    total: groupedNumber(total),
    unread: groupedNumber(unread),
  });
}

function kindTotals({
  highlights,
  notes,
}: Readonly<Pick<HighlightsList["counts"], "highlights" | "notes">>): string {
  return [
    highlights === 0
      ? null
      : plural(highlights, HIGHLIGHT_KINDS.highlight.one, HIGHLIGHT_KINDS.highlight.many),
    notes === 0 ? null : plural(notes, HIGHLIGHT_KINDS.note.one, HIGHLIGHT_KINDS.note.many),
  ]
    .filter((part) => part !== null)
    .join(", ");
}

export function highlightsHeadText(
  counts: Readonly<HighlightsList["counts"]>,
  filters: Readonly<Filters>,
): string {
  if (counts.total === 0) return "";

  if (!isFiltered(filters)) return kindTotals(counts);

  const text = isSearching(filters) ? filters.q.trim() : "";

  return matchLabel(
    HIGHLIGHTS_HEAD,
    { total: counts.total, shown: matchedCount(counts, filters) },
    text,
  );
}
