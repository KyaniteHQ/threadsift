const DEFAULT_IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const ONE_LETTER_I = /[Iıİ]/gu;
const WORD_UNITS = 256;
const HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

function folded(word: string): string {
  return word.replaceAll(ONE_LETTER_I, "i").replaceAll("Σ", "σ").toLowerCase();
}

function started(word: string): string {
  return word.length <= WORD_UNITS ? word : word.slice(0, WORD_UNITS).replace(HIGH_SURROGATE, "");
}

function foldedWords(text: string): ReadonlyArray<string> {
  return (text.replaceAll(DEFAULT_IGNORABLE, "").match(WORD) ?? []).map((word) =>
    started(folded(word)),
  );
}

export function searchTerms(typed: string): ReadonlyArray<string> {
  return [...new Set(foldedWords(typed))];
}

export function searchText(text: string): string {
  return foldedWords(text).join(" ");
}
