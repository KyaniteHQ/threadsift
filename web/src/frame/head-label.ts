import { groupedNumber } from "../../../src/core/contract/format.ts";
import type { HighlightsList } from "../../../src/core/contract/highlights-page-wire.ts";
import { filled } from "../base/filled.ts";
import { isFiltered, isSearching } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { plural } from "../base/plural.ts";
import { matchedCount } from "../store/list-counts.ts";
import type { Ready } from "../store/list-state.ts";
import { searchHeading } from "../store/view-text.ts";

const ITEM_HEAD = {
  one: "1 item",
  many: "{total} items",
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

const HIGHLIGHT_KINDS = {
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

function headLabel(
  words: HeadWords,
  counts: Readonly<{ total: number; shown: number | null }>,
  text: string,
): string {
  const { total, shown } = counts;

  if (shown !== null) return matchLabel(words, { total, shown }, text);

  return filled(total === 1 ? words.one : words.many, { total: groupedNumber(total) });
}

function searchedText(filters: Readonly<Filters>): string {
  return isSearching(filters) ? filters.q.trim() : "";
}

export function itemsHeadText(list: Readonly<Ready>): string {
  if (list.counts.total === 0) return "";

  const { filters } = list;
  const heading = searchHeading(list);

  if (heading !== null) return heading;

  const shown = list.next === null ? list.items.length : matchedCount(list.counts, filters);
  const text = searchedText(filters);
  const partial = filters.view !== "all" || isFiltered(filters);

  return headLabel(ITEM_HEAD, { ...list.counts, shown: partial ? shown : null }, text);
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

  const text = searchedText(filters);

  return matchLabel(
    HIGHLIGHTS_HEAD,
    { total: counts.total, shown: matchedCount(counts, filters) },
    text,
  );
}
