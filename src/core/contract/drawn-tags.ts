export type DrawnTag = "sup" | "sub" | "svg";

export interface TagPair {
  readonly name: DrawnTag;
  readonly end: number;
}

interface OpenTag {
  readonly name: DrawnTag;
  readonly at: number;
}

interface Words {
  readonly from: number;
  readonly to: number;
}

type Tags = ReadonlyArray<string | null>;

const DRAWN_TAG = /^<(\/?)(sup|sub|svg)(?=[\s/>])(?:[^"'>]|"[^"]*"|'[^']*')*>$/iu;

const BREAK_TAG = /^<br(?=[\s/>])(?:[^"'>]|"[^"]*"|'[^']*')*>$/iu;

const ANY_TAG = /^<(\/?)([a-z][^\s/>]*)/iu;

const NAMES: ReadonlyMap<string, DrawnTag> = new Map(
  (["sup", "sub", "svg"] as const).map((name) => [name, name]),
);

const DRAWING_WORDS: ReadonlySet<string> = new Set(["title", "desc"]);

const DEEPEST = 16;

function lettersFor(plain: string, drawn: string): ReadonlyMap<string, string> {
  const letters = Array.from(drawn);

  return new Map(Array.from(plain, (char, at) => [char, letters[at] ?? char]));
}

const LETTERS = {
  sup: lettersFor("0123456789+-−=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ"),
  sub: lettersFor("0123456789+-−=()", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎"),
} as const;

const SIGNS = { sup: "^", sub: "_" } as const;

const PLAIN = /^(?:st|nd|rd|th|er|tm|sm|[^\p{L}\p{N}(]|\[.*\])$/isu;

const ONE_PART = /^(?:.|\p{N}+|\([^()]*\))$/su;

const isSelfClosed = (tag: string): boolean => tag.endsWith("/>");

export const isBreakTag = (tag: string): boolean => BREAK_TAG.test(tag);

export const isDrawnTag = (tag: string): boolean => DRAWN_TAG.test(tag) || isBreakTag(tag);

export function drawnTagPairs(tags: Tags): ReadonlyMap<number, TagPair> {
  const pairs = new Map<number, TagPair>();
  const open: Array<OpenTag> = [];

  tags.forEach((tag, at) => {
    const [, slash, written = ""] = DRAWN_TAG.exec(tag ?? "") ?? [];
    const name = NAMES.get(written.toLowerCase());

    if (tag === null || name === undefined) return;

    if (slash === "") {
      if (name === "svg" && isSelfClosed(tag)) pairs.set(at, { name, end: at });
      else open.push({ name, at });

      if (open.length > DEEPEST) open.shift();

      return;
    }

    const from = open.findLastIndex((other) => other.name === name);
    const [opening] = from === -1 ? [] : open.splice(from);

    if (opening !== undefined) pairs.set(opening.at, { name, end: at });
  });

  return pairs;
}

export function drawingWords(tags: Tags): ReadonlyArray<Words> {
  const found = new Map<string, Words>();
  let depth = 0;
  let from = 0;

  tags.forEach((tag, at) => {
    const [, slash, written = ""] = ANY_TAG.exec(tag ?? "") ?? [];
    const name = written.toLowerCase();

    if (tag === null || name === "" || isSelfClosed(tag)) return;

    if (slash === "") {
      if (depth === 1) from = at + 1;

      depth += 1;

      return;
    }

    depth -= 1;

    if (depth === 1 && DRAWING_WORDS.has(name) && !found.has(name)) {
      found.set(name, { from, to: at });
    }
  });

  return [...found.values()];
}

export function raisedInPlainText(name: "sup" | "sub", written: string): string {
  const words = written.trim();
  const letters = Array.from(words, (char) => LETTERS[name].get(char));

  if (letters.every((letter) => letter !== undefined)) return letters.join("");

  if (PLAIN.test(words)) return words;

  return `${SIGNS[name]}${ONE_PART.test(words) ? words : `(${words})`}`;
}
