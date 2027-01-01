const TAB_COLUMNS = 4;
const CODE_COLUMNS = 4;

const LINE_BREAK = /\r\n?|\n/gu;
const QUOTE = /^(?: {0,3}> ?)*/u;
const QUOTE_MARK = />/gu;
const LIST_MARK = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]{1,4}|$)/u;
const LIST_IN_TEXT = /^[ \t]*(?:[-*+]|1[.)])[ \t]+\S/u;
const FOOTNOTE = /^\[\^[^\s[\]]+\]:/u;
const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/u;
const HEADING = /^[ \t]*#{1,6}(?:[ \t]|$)/u;
const CELL_END = /(?<!\\)\|/gu;
const TABLE_RULE = /^[ \t:|-]+$/u;

interface Fence {
  readonly mark: string;
  readonly quotes: number;
  readonly column: number;
}

export interface Block {
  readonly kind: "paragraph" | "line" | "language";
  readonly from: number;
  readonly to: number;
}

interface Line {
  readonly start: number;
  readonly end: number;
  readonly next: number;
  readonly text: string;
}

function columnsOf(text: string): number {
  let columns = 0;

  for (const char of text) {
    if (char === " ") columns += 1;
    else if (char === "\t") columns += TAB_COLUMNS;
    else break;
  }

  return columns;
}

function* linesOf(text: string, from: number): Generator<Line> {
  for (let start = from; start < text.length;) {
    LINE_BREAK.lastIndex = start;

    const found = LINE_BREAK.exec(text);
    const end = found?.index ?? text.length;
    const next = end + (found?.[0].length ?? 0);

    yield { start, end, next, text: text.slice(start, end) };
    start = next;
  }
}

function isTableRule(line: string): boolean {
  return TABLE_RULE.test(line) && line.includes("|") && line.includes("-");
}

function closes({ mark, column }: Fence, line: string): boolean {
  const closing = line.trim();

  return (
    closing.length >= mark.length &&
    closing === mark.slice(0, 1).repeat(closing.length) &&
    columnsOf(line) < column + CODE_COLUMNS
  );
}

function nextBlank(text: string): number {
  for (const { start, text: line } of linesOf(text, 0)) {
    if (start > 0 && line.trim() === "") return start;
  }

  return text.length;
}

export class MarkdownBlocks {
  private fence: Fence | null = null;
  private lists: Array<number> = [];
  private listQuotes = 0;
  private from: number | null = null;
  private text = "";
  private quotes = 0;
  private inTable = false;

  *of(text: string, resumed: boolean): Generator<Block> {
    const begin = resumed && this.fence === null ? nextBlank(text) : 0;

    this.text = text;
    this.from = null;
    this.quotes = 0;
    this.inTable = false;

    for (const line of linesOf(text, begin)) yield* this.line(line);

    yield* this.ended(text.length);
  }

  private *ended(to: number): Generator<Block> {
    if (this.from !== null) yield { kind: "paragraph", from: this.from, to };

    this.from = null;
  }

  private *cells(from: number, to: number): Generator<Block> {
    let start = from;

    for (const { index } of this.text.slice(from, to).matchAll(CELL_END)) {
      yield { kind: "line", from: start, to: from + index };
      start = from + index + 1;
    }

    yield { kind: "line", from: start, to };
  }

  private isFenced(line: string, rest: string, quotes: number): boolean {
    const { fence } = this;

    if (fence === null) return false;

    const inner = fence.quotes === 0 ? line : rest;
    const left = quotes < fence.quotes || (inner.trim() !== "" && columnsOf(inner) < fence.column);

    if (left || closes(fence, inner)) this.fence = null;

    return !left;
  }

  private interrupts(rest: string): boolean {
    const isCode = columnsOf(rest) >= (this.lists.at(-1) ?? 0) + CODE_COLUMNS;

    const listMark = this.lists.length === 0 ? LIST_IN_TEXT : LIST_MARK;

    return !isCode && [HEADING, listMark, FENCE].some((opening) => opening.test(rest));
  }

  private *line({ start, end, next, text }: Line): Generator<Block> {
    const quote = QUOTE.exec(text)?.[0] ?? "";
    const rest = text.slice(quote.length);
    const quotes = quote.match(QUOTE_MARK)?.length ?? 0;

    if (this.isFenced(text, rest, quotes)) return;

    const blank = rest.trim() === "";

    if (blank || quotes > this.quotes || this.interrupts(rest)) {
      this.inTable = false;
      yield* this.ended(start);
    }

    this.quotes = quotes;
    if (blank) return;
    if (this.inTable) yield* this.cells(end - rest.length, next);
    else if (this.from === null) yield* this.opened(rest, end, next);
    else if (isTableRule(rest)) {
      this.inTable = true;
      yield* this.ended(next);
    }
  }

  private *opened(rest: string, end: number, next: number): Generator<Block> {
    const content = this.listed(rest);

    if (content === null || content.trim() === "") return;

    const from = end - content.length;
    const fence = FENCE.exec(content);

    if (fence === null) {
      if (HEADING.test(content)) yield { kind: "line", from, to: next };
      else this.from = from;
    } else {
      this.fence = {
        mark: fence[1] ?? "",
        quotes: this.quotes,
        column: this.lists.at(-1) ?? 0,
      };
      yield { kind: "language", from: from + fence[0].length, to: end };
    }
  }

  private listed(line: string): string | null {
    let rest = line;
    let column = columnsOf(rest);

    this.lists = this.listQuotes === this.quotes ? this.lists.filter((list) => list <= column) : [];
    this.listQuotes = this.quotes;
    if (column >= (this.lists.at(-1) ?? 0) + CODE_COLUMNS) return null;

    for (let mark = LIST_MARK.exec(rest); mark !== null; mark = LIST_MARK.exec(rest)) {
      column += Math.max(mark[0].trimStart().length, 2);
      this.lists.push(column);
      rest = rest.slice(mark[0].length);
      column += columnsOf(rest);
    }

    if (FOOTNOTE.test(rest)) this.lists.push(column + CODE_COLUMNS);

    return rest;
  }
}
