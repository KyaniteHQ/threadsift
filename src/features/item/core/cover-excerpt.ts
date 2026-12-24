import remarkParse from "remark-parse";
import { unified } from "unified";
import { z } from "zod";

import { splitLines } from "../../../core/contract/format.ts";
import { GFM_PLUGINS } from "../../../core/contract/gfm-markdown.ts";
import { ARTICLE_KIND, KINDS } from "../../../core/contract/item-contract.ts";
import type { Kind } from "../../../core/contract/item-contract.ts";
import { COVER_CHARACTERS } from "../../../core/contract/item-wire.ts";

export const COVER_SOURCE_WINDOW = 4096;

const markdown = unified().use(remarkParse).use(GFM_PLUGINS);

interface CoverNode {
  readonly type: string;
  readonly value?: string;
  readonly alt?: string | null | undefined;
  readonly children?: ReadonlyArray<CoverNode>;
}

function inline(node: Readonly<CoverNode>): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value ?? "";
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "break":
      return " ";
    default:
      return node.children?.map(inline).join("") ?? "";
  }
}

function* blocks(node: Readonly<CoverNode>, article: boolean): Generator<string> {
  if (
    node.type === "paragraph" ||
    (!article && ["heading", "code", "tableCell"].includes(node.type))
  ) {
    const text = inline(node).trim();
    if (text) yield text;
  } else {
    for (const child of node.children ?? []) yield* blocks(child, article);
  }
}

function windowEnd(source: string): number {
  let end = 0;
  for (let points = 0; points < COVER_SOURCE_WINDOW && end < source.length; points++) {
    end += (source.codePointAt(end) ?? 0) > 0xff_ff ? 2 : 1;
  }
  return end;
}

function sourceWindow(source: string): string {
  const end = windowEnd(source);
  if (end === source.length) return source;
  const text = source.slice(0, end);
  const opening = text.lastIndexOf("](");
  if (opening >= 0) {
    let depth = 1;
    for (const match of text.slice(opening + 2).matchAll(/\\.|[()]/gu)) {
      if (match[0] === "(") depth++;
      if (match[0] === ")") depth--;
      if (depth === 0) break;
    }
    if (depth > 0) return text.slice(0, opening) + "](#)";
  }
  return text.replace(/<!--(?:(?!-->)[\s\S])*$/u, "").replace(/<[a-zA-Z/][^>]*$/u, "");
}

function firstParagraph(source: string): string | undefined {
  if (!source.includes("]:")) {
    for (let end = source.indexOf("\n\n", 1); end >= 0; end = source.indexOf("\n\n", end * 2)) {
      const [text] = blocks(markdown.parse(source.slice(0, end)), true);
      if (text !== undefined) return text;
    }
  }

  const [text] = blocks(markdown.parse(source), true);

  return text;
}

function coverBlocks(source: string): ReadonlyArray<string> {
  const lines: Array<string> = [];
  let length = 0;

  for (const block of blocks(markdown.parse(source), false)) {
    lines.push(block);
    length += block.length + 1;
    if (length >= COVER_CHARACTERS * 2) break;
  }

  return lines;
}

export function firstHighlightLine(quote: string): string {
  const [first = ""] = splitLines(quote.trimStart());
  return first;
}

export function coverExcerpt(source: string | null, kind: Kind): string | null {
  if (source === null || source === "") return null;
  const shown = sourceWindow(source);
  const text =
    kind === ARTICLE_KIND ? (firstParagraph(shown) ?? "") : coverBlocks(shown).join("\n");
  return Array.from(text).slice(0, COVER_CHARACTERS).join("") || null;
}

const KindAndSourceSchema = z.tuple([z.enum(KINDS), z.string().nullable()]);

const EXCERPTS_KEPT = 500;

const excerptByPair = new Map<string, string | null>();

export function coverExcerptOfPair(kindAndSource: string): string | null {
  const kept = excerptByPair.get(kindAndSource);
  if (kept !== undefined) return kept;

  const [kind, source] = KindAndSourceSchema.parse(JSON.parse(kindAndSource));
  const excerpt = coverExcerpt(source, kind);

  const [oldest] = excerptByPair.keys();
  if (excerptByPair.size >= EXCERPTS_KEPT && oldest !== undefined) excerptByPair.delete(oldest);
  excerptByPair.set(kindAndSource, excerpt);

  return excerpt;
}
