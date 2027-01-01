import { startsPair } from "./code-points.ts";
import { foundWords, takesWholeWord, termWords } from "./search-terms.ts";
import type { FoundWord } from "./search-terms.ts";
import { shortened } from "./shortened.ts";

const PIECE = { before: 40, after: 120 };
const CUT = "…";

interface Mark {
  readonly at: number;
  readonly end: number;
}

type SoughtTerm = Readonly<{ words: ReadonlyArray<string>; whole: boolean }>;

function startOf(
  recent: ReadonlyArray<FoundWord>,
  { words, whole }: SoughtTerm,
): number | undefined {
  const first = recent.length - words.length;

  if (first < 0) return undefined;

  const matches = words.every((word, index) => {
    const key = recent[first + index]?.key;

    return whole || index < words.length - 1 ? key === word : key?.startsWith(word) === true;
  });

  return matches ? recent[first]?.at : undefined;
}

function* hits(text: string, terms: ReadonlyArray<string>): Generator<Mark> {
  if (terms.length === 0) return;

  const wanted = terms.map((term) => ({ words: termWords(term), whole: takesWholeWord(term) }));
  const longest = Math.max(0, ...wanted.map(({ words }) => words.length));
  const recent: Array<FoundWord> = [];

  for (const word of foundWords(text)) {
    recent.push(word);
    if (recent.length > longest) recent.shift();

    let at = Infinity;

    for (const term of wanted) at = Math.min(at, startOf(recent, term) ?? Infinity);

    if (at !== Infinity) yield { at, end: word.end };
  }
}

export function searchMarks(text: string, terms: ReadonlyArray<string>): ReadonlyArray<Mark> {
  const marks: Array<Mark> = [];

  for (const hit of hits(text, terms)) {
    let { at } = hit;
    let last = marks.at(-1);

    while (last !== undefined && last.end >= at) {
      at = Math.min(at, last.at);
      marks.pop();
      last = marks.at(-1);
    }

    marks.push({ at, end: hit.end });
  }

  return marks;
}

function before(text: string, first: number, hit: Mark, most: number): string {
  const wanted = hit.at - most;

  if (wanted <= first) return text.slice(first, hit.at);

  const cut = text.slice(startsPair(text, wanted - 1) ? wanted - 1 : wanted, hit.at);

  return CUT + cut.slice(cut.search(/\s/u) + 1);
}

export function searchPiece(
  text: string,
  terms: ReadonlyArray<string>,
  around: Readonly<typeof PIECE> = PIECE,
): string | null {
  const [hit] = hits(text, terms);

  if (hit === undefined) return null;

  const lineEnd = text.indexOf("\n", hit.at);
  const last = lineEnd === -1 ? text.length : Math.max(hit.end, lineEnd);
  const first = text.lastIndexOf("\n", hit.at) + 1;

  return (
    before(text, first, hit, around.before) +
    text.slice(hit.at, hit.end) +
    shortened(text.slice(hit.end, last), around.after)
  ).trim();
}
