const DEFAULT_IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const ONE_LETTER_I = /[Iiı]\u0307|[Iıİ]/gu;

function folded(words: string): string {
  return words.replaceAll(ONE_LETTER_I, "i").replaceAll("Σ", "σ").toLowerCase();
}

function wordsOf(text: string): ReadonlyArray<string> {
  return text.replaceAll(DEFAULT_IGNORABLE, "").match(WORD) ?? [];
}

export function searchTerms(typed: string): ReadonlyArray<string> {
  return [...new Set(wordsOf(typed).map((word) => folded(word)))];
}

export function searchText(text: string): string {
  return folded(wordsOf(text).join(" "));
}
