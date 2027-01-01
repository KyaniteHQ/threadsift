import { OpenBrackets } from "./search-brackets.ts";

const PARENTHESES_MAX = 32;
const LABELS_MAX = 10_000;
const CODE_MARKS_MAX = 32;

const TOKEN = /\\[!-/:-@[-`{-~]|`+|<[a-z][a-z\d+.-]{1,31}:[^\s<>]*>|!?\[|\]/giu;
const LABEL = /\[((?:[^[\]\\]|\\[\s\S])+)\]/uy;
const DEFINED = /[ \t>]*\[(?!\^)((?:[^[\]\\]|\\[\s\S])+)\]:/uy;
const FOOTNOTE_MARK = /\[\^([^\s[\]]+)\]/uy;
const FOOTNOTE = /[ \t]*\[\^([^\s[\]]+)\]:/uy;
const SPACE = /\s*/uy;
const LINE_GAP = /[ \t]*(?:(?:\r\n?|\n)[ \t>]*)?/uy;
const LINE_END = /[ \t]*(?:\r\n?|\n|$)/uy;
const TITLE = /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\((?:[^()\\]|\\[\s\S])*\)/uy;
const POINTED = /<(?:[^<>\r\n\\]|\\.)*>/uy;
const PUNCTUATION = /[!-/:-@[-`{-~]/u;

export type Hide = (from: number, to: number, left: string) => void;

const NOTHING_LEFT = " ";

const EMPTY_ADDRESS = "()";

function foundAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;

  return pattern.exec(text);
}

function past(pattern: RegExp, text: string, at: number): number {
  return at + (foundAt(pattern, text, at)?.[0].length ?? 0);
}

function bareEnd(text: string, from: number): number | null {
  let depth = 0;
  let at = from;

  for (; at < text.length && text.charAt(at) > " " && text.charAt(at) !== "\u007F"; at += 1) {
    const char = text.charAt(at);

    if (char === "\\" && PUNCTUATION.test(text.charAt(at + 1))) at += 1;
    else if (char === "(") depth += 1;
    else if (char === ")") {
      if (depth === 0) return at;
      depth -= 1;
    }

    if (depth > PARENTHESES_MAX) return null;
  }

  return depth === 0 ? at : null;
}

function destinationEnd(text: string, from: number): number | null {
  if (text.charAt(from) !== "<") return bareEnd(text, from);

  const to = past(POINTED, text, from);

  return to === from ? null : to;
}

function resourceEnd(text: string, open: number): number | null {
  const to = destinationEnd(text, past(SPACE, text, open + 1));

  if (to === null) return null;

  let at = past(SPACE, text, to);

  if (at > to) at = past(SPACE, text, past(TITLE, text, at));

  return text.charAt(at) === ")" ? at + 1 : null;
}

interface Definition {
  readonly label: string;
  readonly to: number;
}

function definitionAt(text: string, from: number): Definition | null {
  const found = foundAt(DEFINED, text, from);
  const label = found?.[1];

  if (found === null || label === undefined) return null;

  const opens = past(LINE_GAP, text, from + found[0].length);
  const to = destinationEnd(text, opens);

  if (to === null || to === opens) return null;

  const gap = past(LINE_GAP, text, to);
  const title = gap === to ? gap : past(TITLE, text, gap);
  const titled = title === gap ? null : foundAt(LINE_END, text, title);

  if (titled !== null) return { label, to: title + titled[0].length };

  const end = foundAt(LINE_END, text, to);

  return end === null ? null : { label, to: to + end[0].length };
}

type CodeEnd = (from: number, marks: number) => number | null;

function codeEnds(text: string): CodeEnd {
  const next = new Map<number, number>();

  return (from, marks) => {
    let at = text.indexOf("`", Math.max(next.get(marks) ?? 0, from));

    while (at !== -1) {
      let to = at;

      while (text.charAt(to) === "`") to += 1;

      if (to - at === marks) {
        next.set(marks, at);

        return to;
      }

      at = text.indexOf("`", to);
    }

    next.set(marks, text.length);

    return null;
  };
}

function keyOf(label: string): string {
  return label.trim().replaceAll(/\s+/gu, " ").toLowerCase();
}

function added(labels: Set<string>, label: string): void {
  if (labels.size < LABELS_MAX) labels.add(keyOf(label));
}

interface Scan {
  readonly codeEnd: CodeEnd;
  readonly brackets: OpenBrackets;
  readonly whole: boolean;
  readonly hide: Hide;
}

export class HiddenPlaces {
  private readonly links = new Set<string>();
  private readonly footnotes = new Set<string>();

  learn(text: string, whole: boolean): void {
    const at = this.definitions(text, whole, (label) => {
      added(this.links, label);
    });
    const footnote = foundAt(FOOTNOTE, text, at)?.[1];

    if (footnote !== undefined) added(this.footnotes, footnote);
  }

  hideIn(paragraph: string, whole: boolean, hide: Hide): void {
    const at = this.definitions(paragraph, whole, (_, from, to) => {
      hide(from, to, NOTHING_LEFT);
    });
    const footnote = past(FOOTNOTE, paragraph, at);

    if (footnote > at) hide(at, footnote, NOTHING_LEFT);
    this.hideFrom(paragraph, footnote, whole, hide);
  }

  private definitions(
    text: string,
    whole: boolean,
    take: (label: string, from: number, to: number) => void,
  ): number {
    let at = 0;

    for (let found = definitionAt(text, at); found !== null; found = definitionAt(text, at)) {
      if (!whole && found.to === text.length) break;

      take(found.label, at, found.to);
      at = found.to;
    }

    return at;
  }

  private linkEnd(text: string, from: number): number | null {
    if (text.charAt(from) === "(") return resourceEnd(text, from);
    if (text.charAt(from) !== "[" || this.links.size === 0) return null;

    const found = foundAt(LABEL, text, from);

    return found !== null && this.links.has(keyOf(found[1] ?? "")) ? from + found[0].length : null;
  }

  private footnoteEnd(text: string, from: number): number | null {
    if (this.footnotes.size === 0) return null;

    const found = foundAt(FOOTNOTE_MARK, text, from);

    return found !== null && this.footnotes.has(keyOf(found[1] ?? ""))
      ? from + found[0].length
      : null;
  }

  private afterBracket(text: string, from: number, { brackets, hide }: Scan): number {
    const closed = brackets.close();
    const end = closed === null ? null : this.linkEnd(text, from);

    if (end === null) return from;
    if (closed === "link") brackets.linked();
    hide(from, end, EMPTY_ADDRESS);

    return end;
  }

  private afterToken(
    text: string,
    { 0: mark, index: from }: Readonly<RegExpExecArray>,
    scan: Scan,
  ): number | null {
    const to = from + mark.length;

    if (mark === "]") return this.afterBracket(text, to, scan);

    if (mark.startsWith("`")) {
      if (mark.length > CODE_MARKS_MAX) return null;

      return scan.codeEnd(to, mark.length) ?? (scan.whole ? to : null);
    }

    if (!mark.endsWith("[") || mark.startsWith("\\")) return to;

    const footnote = mark === "[" ? this.footnoteEnd(text, from) : null;

    if (footnote === null) scan.brackets.open(mark === "![");
    else scan.hide(from, footnote, NOTHING_LEFT);

    return footnote ?? to;
  }

  hideFrom(text: string, start: number, whole: boolean, hide: Hide): void {
    const scan = { codeEnd: codeEnds(text), brackets: new OpenBrackets(), whole, hide };
    let at: number | null = start;

    while (at !== null) {
      const token = foundAt(TOKEN, text, at);

      at = token === null ? null : this.afterToken(text, token, scan);
    }
  }
}
