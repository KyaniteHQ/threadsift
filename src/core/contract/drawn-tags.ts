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

export interface WrittenPart {
  readonly tag: string | null;
  readonly hasWords: () => boolean;
}

interface WordNode<Node> {
  readonly value?: string | undefined;
  readonly children?: ReadonlyArray<Node> | undefined;
}

export function holdsWords<Node extends WordNode<Node>>(
  node: Node,
  isPicture: (node: Node) => boolean,
): boolean {
  return (
    (node.value ?? "").trim() !== "" ||
    isPicture(node) ||
    (node.children ?? []).some((child) => holdsWords(child, isPicture))
  );
}

type WrittenParts = ReadonlyArray<WrittenPart>;

const DRAWN_TAG = /^<(\/?)(sup|sub|svg)(?=[\s/>])(?:[^"'>]|"[^"]*"|'[^']*')*>$/iu;

const BREAK_TAG = /^<br(?=[\s/>])(?:[^"'>]|"[^"]*"|'[^']*')*>$/iu;

const ANY_TAG = /^<(\/?)([a-z][^\s/>]*)/iu;

const NAMES: ReadonlyMap<string, DrawnTag> = new Map(
  (["sup", "sub", "svg"] as const).map((name) => [name, name]),
);

const DRAWING_WORDS: ReadonlySet<string> = new Set(["title", "desc"]);

const HOLDS_WORDS = [
  ...DRAWING_WORDS,
  "text",
  "style",
  "script",
  "metadata",
  "foreignobject",
] as const;

const UNREAD = /<(style|script|textarea)(?=[\s/>])/iuy;

const UNREAD_PART = /^<(?:style|script|textarea)(?=[\s/>])[\s\S]*<\/[a-z]+\s*>$/iu;

const ONE_TAG = /<\/?[a-z](?:[^<>"']|"[^"<]*"|'[^'<]*')*>/iuy;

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

const FORMULA = /^\p{L}$|[\p{N}+=×·÷−]|^-/u;

const NOT_FORMULA = /^\[.*\]$|\p{L}{2}\s|\s\p{L}{2}/su;

const ONE_PART = /^(?:.|\p{N}+|\([^()]*\))$/su;

const isSelfClosed = (tag: string): boolean => tag.endsWith("/>");

export const isBreakTag = (tag: string): boolean => BREAK_TAG.test(tag);

function endOfUnread(html: string, open: number): number | null {
  const isComment = html.startsWith("<!--", open);

  UNREAD.lastIndex = open;

  const name = isComment ? undefined : UNREAD.exec(html)?.[1];

  if (!isComment && name === undefined) return null;

  const close = isComment ? /-->/gu : new RegExp(`</${name ?? ""}\\s*>`, "giu");

  close.lastIndex = open;

  return close.test(html) ? close.lastIndex : html.length;
}

function endOfTag(html: string, open: number): number | null {
  ONE_TAG.lastIndex = open;

  return ONE_TAG.test(html) ? ONE_TAG.lastIndex : null;
}

export function cutAtTags(html: string): ReadonlyArray<string> {
  const parts: Array<string> = [];
  let from = 0;
  let open = html.indexOf("<");

  while (open !== -1) {
    const end = endOfUnread(html, open) ?? endOfTag(html, open);

    if (end !== null) {
      if (from < open) parts.push(html.slice(from, open));

      parts.push(html.slice(open, end));
      from = end;
    }

    open = html.indexOf("<", end ?? open + 1);
  }

  if (from < html.length) parts.push(html.slice(from));

  return parts;
}

export function drawnTagPairs(parts: WrittenParts): ReadonlyMap<number, TagPair> {
  const pairs = new Map<number, TagPair>();
  const open: Array<OpenTag> = [];

  parts.forEach(({ tag }, at) => {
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

    if (opening === undefined) return;

    if (name !== "svg" || wordsOfDrawing(parts.slice(opening.at, at + 1)) !== null) {
      pairs.set(opening.at, { name, end: at });
    }
  });

  return pairs;
}

class OpenElements {
  private readonly names: Array<string> = [];
  private readonly counts = new Map<string, number>();

  public get size(): number {
    return this.names.length;
  }

  public holdWords(): boolean {
    return HOLDS_WORDS.some((name) => this.has(name));
  }

  public open(name: string): void {
    this.names.push(name);
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1);
  }

  public close(name: string): boolean {
    if (!this.has(name)) return false;

    for (let last = this.names.pop(); last !== undefined; last = this.names.pop()) {
      this.counts.set(last, (this.counts.get(last) ?? 0) - 1);

      if (last === name) return true;
    }

    return false;
  }

  private has(name: string): boolean {
    return (this.counts.get(name) ?? 0) > 0;
  }
}

export function wordsOfDrawing(parts: WrittenParts): ReadonlyArray<Words> | null {
  const found = new Map<string, Words>();
  const elements = new OpenElements();
  let from = 0;

  for (const [at, { tag, hasWords }] of parts.entries()) {
    const [, slash, written = ""] = ANY_TAG.exec(tag ?? "") ?? [];
    const name = written.toLowerCase();

    if (tag === null) {
      if (!elements.holdWords() && hasWords()) return null;
    } else if (slash === "" && !isSelfClosed(tag) && !UNREAD_PART.test(tag)) {
      if (elements.size === 1) from = at + 1;

      elements.open(name);
    } else if (
      slash === "/" &&
      elements.close(name) &&
      elements.size === 1 &&
      DRAWING_WORDS.has(name) &&
      !found.has(name)
    ) {
      found.set(name, { from, to: at });
    }
  }

  return [...found.values()];
}

export function raisedInPlainText(name: "sup" | "sub", written: string): string {
  const words = written.trim();
  const letters = Array.from(words, (char) => LETTERS[name].get(char));

  if (letters.every((letter) => letter !== undefined)) return letters.join("");

  if (!FORMULA.test(words) || NOT_FORMULA.test(words)) return words;

  return `${SIGNS[name]}${ONE_PART.test(words) ? words : `(${words})`}`;
}
