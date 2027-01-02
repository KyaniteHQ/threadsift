import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { z } from "zod";

import { GFM_PLUGINS, HAST_HANDLERS } from "./gfm-markdown.ts";
import { isGenerated } from "./projection-markers.ts";
import type { GeneratedProperties } from "./projection-markers.ts";
import { pictureText } from "./reader-url.ts";
import { treeNodes } from "./tree-nodes.ts";
import { wordCount } from "./word-count.ts";

interface HastProperties extends GeneratedProperties {
  readonly alt?: unknown;
  readonly title?: unknown;
  readonly className?: unknown;
  readonly src?: unknown;
  readonly href?: unknown;
  readonly dataHighlights?: unknown;
  readonly dataCallout?: unknown;
  readonly dataSlug?: unknown;
  readonly dataTex?: unknown;
  readonly dataBlock?: unknown;
  readonly dataOffsets?: unknown;
  readonly dir?: unknown;
  readonly hidden?: unknown;
}

export interface HastNode {
  readonly position?:
    | {
        readonly start: { readonly column: number; readonly offset?: number | undefined };
        readonly end?: { readonly offset?: number | undefined } | undefined;
      }
    | undefined;
  readonly type: string;
  readonly value?: string;
  readonly tagName?: string;
  readonly properties?: HastProperties;
  readonly children?: ReadonlyArray<HastNode>;
}

interface Cell {
  readonly char: string;
  readonly node: HastNode | null;
  readonly index: number;
}

interface Chunk {
  readonly node: HastNode | null;
  readonly value: string;
}

export interface Piece {
  readonly node: HastNode;
  readonly from: number;
  readonly to: number;
  readonly at: number;
  readonly length: number;
}

interface Run extends Piece {
  to: number;
  length: number;
}

interface Projection {
  readonly text: string;
  readonly pieces: ReadonlyArray<Piece>;
}

const PROCESSOR = unified()
  .use(remarkParse)
  .use(GFM_PLUGINS)
  .use(remarkRehype, { allowDangerousHtml: true, handlers: HAST_HANDLERS });

const FLOW = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "section",
  "div",
  "hr",
]);

export const TEXT = z
  .string()
  .nullish()
  .transform((value) => value ?? "");

const COLLAPSIBLE = new Set([" ", "\t", "\n", "\f", "\r"]);

export const BLOCK_BREAK = "\n";

const BREAK: Cell = { char: BLOCK_BREAK, node: null, index: 0 };

const TAB: Cell = { char: "\t", node: null, index: 0 };

function cellsOf(node: HastNode, value: string): Array<Cell> {
  const cells: Array<Cell> = [];
  let index = 0;

  for (const char of value) {
    cells.push({ char, node, index });
    index += char.length;
  }

  return cells;
}

function collapse(run: ReadonlyArray<Chunk | null>): Array<Cell> {
  const cells: Array<Cell> = [];
  let atLineStart = true;
  let gap: Cell | null = null;

  const put = (char: string, node: HastNode | null, index: number): void => {
    if (COLLAPSIBLE.has(char)) {
      if (!atLineStart) gap ??= { char: " ", node, index };

      return;
    }

    if (gap !== null) cells.push(gap);

    cells.push({ char, node, index });
    atLineStart = false;
    gap = null;
  };

  for (const chunk of run) {
    if (chunk === null) {
      cells.push(BREAK);
      atLineStart = true;
      gap = null;
    } else {
      let index = 0;

      for (const char of chunk.value) {
        put(char, chunk.node, index);
        index += char.length;
      }
    }
  }

  const first = cells.findIndex((cell) => cell !== BREAK);

  return first === -1 ? [] : cells.slice(first, cells.findLastIndex((cell) => cell !== BREAK) + 1);
}

function joined(parts: ReadonlyArray<ReadonlyArray<Cell>>, separator: Cell): Array<Cell> {
  const cells: Array<Cell> = [];

  parts.forEach((part, at) => {
    if (at > 0) cells.push(separator);

    for (const cell of part) cells.push(cell);
  });

  return cells;
}

function codeCells(node: Readonly<HastNode>): Array<Cell> {
  return treeNodes(node).flatMap((each) =>
    each.type === "text" || each.type === "raw" ? cellsOf(each, each.value ?? "") : [],
  );
}

export function imageText({ properties }: Readonly<HastNode>): string {
  return pictureText(TEXT.parse(properties?.alt), TEXT.parse(properties?.src));
}

function rowsOf(table: Readonly<HastNode>): Array<HastNode> {
  const isRow = ({ tagName }: Readonly<HastNode>) => tagName === "tr";

  return treeNodes<HastNode>(table, (node) => node.type === "element" && !isRow(node)).filter(
    (node) => isRow(node),
  );
}

class Projector {
  private readonly blocks: Array<Array<Cell>> = [];
  private readonly run: Array<Chunk | null> = [];

  public cells(): Array<Cell> {
    this.flush();

    return joined(this.blocks, BREAK);
  }

  public visit(node: Readonly<HastNode>): void {
    if (node.type === "text" || node.type === "raw") {
      this.run.push({ node, value: node.value ?? "" });
    } else if (node.type === "element") this.element(node);
    else this.children(node);
  }

  private children(node: Readonly<HastNode>): void {
    for (const child of node.children ?? []) this.visit(child);
  }

  private flush(): void {
    const cells = collapse(this.run);
    this.run.length = 0;

    if (cells.length > 0) this.blocks.push(cells);
  }

  private cell(cell: Readonly<HastNode>): Array<Cell> {
    const inner = new Projector();
    inner.children(cell);

    return inner.cells();
  }

  private table(table: Readonly<HastNode>): void {
    this.flush();

    for (const row of rowsOf(table)) {
      const cells = (row.children ?? [])
        .filter(({ tagName }) => tagName === "td" || tagName === "th")
        .map((cell) => this.cell(cell));

      if (cells.some((cell) => cell.length > 0)) this.blocks.push(joined(cells, TAB));
    }
  }

  private code(node: Readonly<HastNode>): void {
    this.flush();

    const cells = codeCells(node);

    if (cells.at(-1)?.char === "\n") cells.pop();

    if (cells.length > 0) this.blocks.push(cells);
  }

  private element(node: Readonly<HastNode>): void {
    const { tagName = "" } = node;

    if (tagName === "input" || isGenerated(node)) return;

    if (tagName === "br") this.run.push(null);
    else if (tagName === "img") this.run.push({ node, value: imageText(node) });
    else if (tagName === "pre") this.code(node);
    else if (tagName === "table") this.table(node);
    else if (FLOW.has(tagName)) {
      this.flush();
      this.children(node);
      this.flush();
    } else this.children(node);
  }
}

function piecesOf(cells: ReadonlyArray<Cell>): Array<Piece> {
  const pieces: Array<Run> = [];
  let last: Run | undefined;

  cells.forEach(({ char, node, index }, at) => {
    if (node === null) return;

    if (last?.node === node && last.to === index && last.at + last.length === at) {
      last.to = index + char.length;
      last.length += 1;
    } else {
      last = { node, from: index, to: index + char.length, at, length: 1 };
      pieces.push(last);
    }
  });

  return pieces;
}

function textOf(cells: ReadonlyArray<Cell>): string {
  return cells.map(({ char }) => char).join("");
}

function cellsIn(root: Readonly<HastNode>): Array<Cell> {
  const projector = new Projector();

  projector.visit(root);

  return projector.cells();
}

export function projectTree(root: Readonly<HastNode>): Projection {
  const cells = cellsIn(root);

  return { text: textOf(cells), pieces: piecesOf(cells) };
}

export interface SourceRange {
  readonly start: number;
  readonly end: number;
}

function rangeOf({ position }: Readonly<HastNode>): SourceRange | null {
  const start = position?.start.offset;
  const end = position?.end?.offset;

  return start === undefined || end === undefined ? null : { start, end };
}

function rangesIn(root: Readonly<HastNode>): ReadonlyMap<HastNode, SourceRange | null> {
  const ranges = new Map<HastNode, SourceRange | null>([[root, rangeOf(root)]]);

  for (const node of treeNodes<HastNode>(root)) {
    for (const child of node.children ?? []) {
      ranges.set(child, rangeOf(child) ?? ranges.get(node) ?? null);
    }
  }

  return ranges;
}

export function textTree(markdown: string): HastNode {
  return PROCESSOR.runSync(PROCESSOR.parse(markdown));
}

export function projectSources(markdown: string) {
  const root = textTree(markdown);
  const ranges = rangesIn(root);
  const cells = cellsIn(root);

  return {
    text: textOf(cells),
    sources: cells.map(({ char, node }) =>
      node === null || COLLAPSIBLE.has(char) ? null : (ranges.get(node) ?? null),
    ),
  };
}

export function projectWithTree(markdown: string) {
  const tree = PROCESSOR.parse(markdown);

  return { tree, text: textOf(cellsIn(PROCESSOR.runSync(tree))) };
}

const NON_PROSE = /[^\p{L}\p{M}\p{N} .,!?'\n-]/u;
const NON_WORD_HYPHEN = /(?<![\p{L}\p{N}])-|-(?![\p{L}\p{N}])/u;
const LIST_OR_LINK = /^\d+\.|www\./imu;
const SPACE_TO_COLLAPSE = /^ | $| {2}|(?<!\n)\n(?!\n)/mu;

export function projectText(markdown: string): string {
  if (
    !NON_PROSE.test(markdown) &&
    (!markdown.includes("-") || !NON_WORD_HYPHEN.test(markdown)) &&
    !LIST_OR_LINK.test(markdown) &&
    !SPACE_TO_COLLAPSE.test(markdown)
  ) {
    return markdown.includes("\n") ? markdown.trim().replaceAll(/\n{2,}/gu, BLOCK_BREAK) : markdown;
  }

  return projectWithTree(markdown).text;
}

export function articleWordCount(markdown: string): number {
  return wordCount(projectText(markdown));
}
