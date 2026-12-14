import remarkParse from "remark-parse";
import { unified } from "unified";

import { splitLines } from "../../../core/contract/format.ts";
import { GFM_PLUGINS } from "../../../core/contract/gfm-markdown.ts";
import { ARTICLE_KIND } from "../../../core/contract/item-contract.ts";
import type { Kind } from "../../../core/contract/item-contract.ts";
import { COVER_CHARACTERS } from "../../../core/contract/item-wire.ts";
import { QUOTES_NOT_SAVED_NOTE, isQuoteHeaderLink } from "../../../core/contract/x-quote-block.ts";

export const COVER_SOURCE_WINDOW = 4096;

const markdown = unified().use(remarkParse).use(GFM_PLUGINS);

interface CoverNode {
  readonly type: string;
  readonly value?: string;
  readonly alt?: string | null | undefined;
  readonly url?: string;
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

function startsQuoteChain({ type, children = [] }: Readonly<CoverNode>): boolean {
  if (type !== "blockquote") return false;

  const [first] = children;
  const [link, ...rest] = first?.children ?? [];

  return (
    first?.type === "paragraph" &&
    (inline(first) === QUOTES_NOT_SAVED_NOTE ||
      (link?.type === "link" && rest.length === 0 && isQuoteHeaderLink(link.url ?? "")))
  );
}

function beforeQuoteChain(root: Readonly<CoverNode>): Readonly<CoverNode> {
  const children = root.children ?? [];
  const quote = children.findIndex((child) => startsQuoteChain(child));

  return quote === -1 ? root : { ...root, children: children.slice(0, quote) };
}

function sourceWindow(source: string): string {
  const points = Array.from(source);
  if (points.length <= COVER_SOURCE_WINDOW) return source;
  const text = points.slice(0, COVER_SOURCE_WINDOW).join("");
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

export function firstHighlightLine(quote: string): string {
  const [first = ""] = splitLines(quote.trimStart());
  return first;
}

export function coverExcerpt(source: string | null, kind: Kind): string | null {
  if (source === null || source === "") return null;
  const article = kind === ARTICLE_KIND;
  const tree = markdown.parse(sourceWindow(source));
  const root = kind === "x-post" ? beforeQuoteChain(tree) : tree;
  const lines: Array<string> = [];
  let length = 0;
  for (const block of blocks(root, article)) {
    lines.push(block);
    length += block.length + 1;
    if (article || length >= COVER_CHARACTERS * 2) break;
  }
  return Array.from(lines.join("\n")).slice(0, COVER_CHARACTERS).join("") || null;
}
