import { codePointCount } from "./code-points.ts";

const DEFAULT_IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
const UNSPACED_SCRIPTS = String.raw`\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}`;
const UNSPACED_LETTER = String.raw`[[\p{L}\p{N}]&&[${UNSPACED_SCRIPTS}]]`;
const WORD = new RegExp(
  String.raw`(?!\p{Default_Ignorable_Code_Point})(?:${UNSPACED_LETTER}[\p{M}\p{Default_Ignorable_Code_Point}]*|[\p{L}\p{N}][[\p{L}\p{N}\p{M}\p{Default_Ignorable_Code_Point}]--${UNSPACED_LETTER}]*)`,
  "gv",
);
const UNSPACED = new RegExp(`^[${UNSPACED_SCRIPTS}]`, "v");
const ONE_UNSPACED_LETTER = new RegExp(`^${UNSPACED_LETTER}$`, "v");
const BEYOND_ASCII = /[^ -~]/u;
const ONE_LETTER_I = /[Iiı]\u0307|[Iıİ]/gu;
const ACCENTED_LATIN = /[\p{Script=Latin}--[A-Za-z]]/gv;
const ACCENTS = /[\u0300-\u036F]/gu;
const PHRASE_SPACE = " ";

export interface FoundWord {
  readonly key: string;
  readonly at: number;
  readonly end: number;
}

export function isUnspaced(letter: string): boolean {
  return UNSPACED.test(letter);
}

function folded(words: string): string {
  if (!BEYOND_ASCII.test(words)) return words.toLowerCase();
  if (ONE_UNSPACED_LETTER.test(words)) return words.normalize("NFC");

  return words
    .replaceAll(DEFAULT_IGNORABLE, "")
    .replaceAll(ONE_LETTER_I, "i")
    .replaceAll(/[Σς]/gu, "σ")
    .toLowerCase()
    .normalize("NFC")
    .replaceAll(ACCENTED_LATIN, (letter) => letter.normalize("NFD"))
    .replaceAll(ACCENTS, "");
}

export function* foundWords(text: string): Generator<FoundWord> {
  for (const { 0: word, index } of text.matchAll(WORD)) {
    yield { key: folded(word), at: index, end: index + word.length };
  }
}

export function searchTerms(typed: string): ReadonlyArray<string> {
  const terms: Array<string> = [];
  let runEnd = -1;

  for (const { key, at, end } of foundWords(typed)) {
    const unspaced = isUnspaced(key);
    const before = unspaced && at === runEnd ? terms.pop() : undefined;

    terms.push(before === undefined ? key : before + PHRASE_SPACE + key);
    runEnd = unspaced ? end : -1;
  }

  return [...new Set(terms)];
}

export function searchText(text: string): string {
  return folded((text.match(WORD) ?? []).join(" "));
}

export function termWords(term: string): ReadonlyArray<string> {
  return term.split(PHRASE_SPACE);
}

export function takesWholeWord(term: string): boolean {
  return codePointCount(term) === 1;
}
