import remarkParse from "remark-parse";
import { unified } from "unified";
import { z } from "zod";

import {
  drawnTagPairs,
  holdsWords,
  isBreakTag,
  raisedInPlainText,
  wordsOfDrawing,
} from "../../../core/contract/drawn-tags.ts";
import type { WrittenPart } from "../../../core/contract/drawn-tags.ts";
import { readAroundFormulas } from "../../../core/contract/exact-quotes.ts";
import { splitLines } from "../../../core/contract/format.ts";
import { GFM_PLUGINS } from "../../../core/contract/gfm-markdown.ts";
import { ARTICLE_KIND, KINDS, SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import type { Kind } from "../../../core/contract/item-contract.ts";
import { COVER_CHARACTERS } from "../../../core/contract/item-wire.ts";
import { treeNodes } from "../../../core/contract/tree-nodes.ts";
import type { MarkdownNode } from "../../../core/kernel/markdown-images.ts";

export const COVER_SOURCE_WINDOW = 4096;

const markdown = unified().use(remarkParse).use(GFM_PLUGINS);

function inline({ type, value, alt }: Readonly<MarkdownNode>): string {
  switch (type) {
    case "text":
    case "inlineCode":
    case "code":
      return value ?? "";
    case "image":
    case "imageReference":
      return alt ?? "";
    case "break":
      return " ";
    case "html":
      return isBreakTag(value ?? "") ? " " : "";
    default:
      return "";
  }
}

const isPicture = ({ type }: Readonly<MarkdownNode>): boolean =>
  type === "image" || type === "imageReference";

const partOf = (node: Readonly<MarkdownNode>): WrittenPart => ({
  tag: node.type === "html" ? (node.value ?? "") : null,
  hasWords: () => holdsWords(node, isPicture),
});

function drawingIn(nodes: ReadonlyArray<MarkdownNode>): string {
  return (wordsOfDrawing(nodes.map((node) => partOf(node))) ?? [])
    .map(({ from, to }) => wordsOf(nodes.slice(from, to)).trim())
    .filter((words) => words !== "")
    .join(": ");
}

function wordsOf(nodes: ReadonlyArray<MarkdownNode>): string {
  const pairs = drawnTagPairs(nodes.map((node) => partOf(node)));

  const between = (from: number, to: number): string => {
    let words = "";

    for (let at = from; at < to; at += 1) {
      const pair = pairs.get(at);
      const [node] = nodes.slice(at, at + 1);

      if (pair !== undefined) {
        words +=
          pair.name === "svg"
            ? drawingIn(nodes.slice(at, pair.end + 1))
            : raisedInPlainText(pair.name, between(at + 1, pair.end));
        at = pair.end;
      } else if (node !== undefined) words += inline(node) + wordsOf(node.children ?? []);
    }

    return words;
  };

  return between(0, nodes.length);
}

function blocks(root: Readonly<MarkdownNode>, article: boolean): ReadonlyArray<string> {
  const isBlock = ({ type }: Readonly<MarkdownNode>) =>
    type === "paragraph" || (!article && ["heading", "code", "tableCell"].includes(type));

  return treeNodes(root, (node) => !isBlock(node))
    .filter((node) => isBlock(node))
    .map((block) => wordsOf([block]).trim())
    .filter((text) => text !== "");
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

function postExcerpt(source: string): string {
  const end = source.indexOf("\n\n", COVER_CHARACTERS);
  if (end >= 0 && !source.includes("]:")) {
    const prefix = blocks(markdown.parse(source.slice(0, end)), false).join("\n");
    if (Array.from(prefix).length >= COVER_CHARACTERS) return prefix;
  }

  return blocks(markdown.parse(source), false).join("\n");
}

export function firstHighlightLine(quote: string): string {
  const [first = ""] = splitLines(quote.trimStart());
  return Array.from(first).slice(0, COVER_CHARACTERS).join("");
}

function pastedLines(source: string): string {
  return splitLines(source)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
}

function coverWords(source: string, kind: Kind): string {
  if (SOURCE_OF_KIND[kind] === "reddit") return pastedLines(source);

  const shown = sourceWindow(source);

  const read = (text: string): string =>
    kind === ARTICLE_KIND ? (firstParagraph(text) ?? "") : postExcerpt(text);

  return SOURCE_OF_KIND[kind] === "x" ? read(shown) : readAroundFormulas(shown, read);
}

function coverExcerpt(source: string | null, kind: Kind): string | null {
  if (source === null || source === "") return null;
  return Array.from(coverWords(source, kind)).slice(0, COVER_CHARACTERS).join("") || null;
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
