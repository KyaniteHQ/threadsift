export const LIMIT = 200;

export const codePointsIn = (text: string): number => Array.from(text).length;

export const owedStatus = (query: string): 200 | 400 => (codePointsIn(query) <= LIMIT ? 200 : 400);

export const caseVariants = (
  query: string,
): Readonly<Record<"typed" | "capitals" | "small", string>> => ({
  typed: query,
  capitals: query.toUpperCase(),
  small: query.toLowerCase(),
});

const I_LETTERS = new Set(["i", "I", "ı", "İ"]);

const UPPER_CASE_OF_ANOTHER_LETTER = new Set([
  ...Array.from({ length: 9 }, (_, at) => String.fromCodePoint(0x1c_80 + at)),
  "ŉ",
]);

const excludedLetter = (letter: string): boolean =>
  !I_LETTERS.has(letter) &&
  (letter === "ß" ||
    UPPER_CASE_OF_ANOTHER_LETTER.has(letter) ||
    (/^\p{L}$/u.test(letter) && /\p{M}/u.test(letter.normalize("NFD"))));

export const excludedFromCaseLaw = (text: string): boolean =>
  Array.from(text).some((letter) => excludedLetter(letter));
