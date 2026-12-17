export const LIMIT = 200;

export const owedStatus = (query: string): 200 | 400 => (query.length <= LIMIT ? 200 : 400);

export const caseVariants = (
  query: string,
): Readonly<Record<"typed" | "capitals" | "small", string>> => ({
  typed: query,
  capitals: query.toUpperCase(),
  small: query.toLowerCase(),
});

const I_LETTERS = new Set(["i", "I", "ı", "İ"]);

const excludedLetter = (letter: string): boolean =>
  !I_LETTERS.has(letter) &&
  (letter === "ß" || (/^\p{L}$/u.test(letter) && /\p{M}/u.test(letter.normalize("NFD"))));

export const excludedFromCaseLaw = (text: string): boolean =>
  Array.from(text).some((letter) => excludedLetter(letter));
