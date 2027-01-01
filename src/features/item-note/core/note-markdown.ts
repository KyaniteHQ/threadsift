import { collapsed, splitLines } from "../../../core/contract/format.ts";
import { isReadableUrl } from "../../../core/contract/reader-url.ts";
import { treeNodes } from "../../../core/contract/tree-nodes.ts";
import {
  joinNoteParts,
  plainMarkdown,
  spacedIndents,
} from "../../../core/kernel/markdown-escape.ts";
import {
  altText,
  destinationOf,
  imageOf,
  inlineImage,
  markdownTree,
  resourceLink,
} from "../../../core/kernel/markdown-images.ts";
import type { MarkdownImage, MarkdownNode } from "../../../core/kernel/markdown-images.ts";

type BesideNote = (destination: string) => string | undefined;

function noteImage(image: Readonly<MarkdownImage>, beside: BesideNote): string {
  const name = beside(image.destination);
  if (name !== undefined) return inlineImage(image, name);
  if (!isReadableUrl(image.destination)) return plainMarkdown(collapsed(image.alt));

  const url = image.destination
    .replaceAll("&", "&amp;")
    .replaceAll(/[<>\\\s]/gu, encodeURIComponent);
  return resourceLink(noteSyntax(altText(image.alt || image.destination)), `<${url}>`, image.title);
}

function labelText(label: Readonly<MarkdownNode>): string {
  return treeNodes(label)
    .map(({ type, value, alt }) => (type === "break" ? " " : (value ?? alt ?? "")))
    .join("");
}

function literalLines(source: string): ReadonlyMap<number, string> {
  const literal = new Map<number, string>();

  for (const { type, value, position } of markdownTree(source).nodes) {
    const line = position?.start.line;
    const offset = position?.start.offset;
    if (type !== "code" || line === undefined || offset === undefined) continue;

    const first = /[`~]/u.test(source.charAt(offset)) ? line + 1 : line;
    for (const [at, text] of splitLines(value ?? "").entries()) literal.set(first + at, text);
  }

  return literal;
}

const SEPARATE_PARTS_MAX = 256;

function independentBlock(block: string): boolean {
  if (/```|~~~/u.test(block)) return /^(```|~~~)\w*\n[^`~]*\n\1$/u.test(block);
  if (block.startsWith("![")) return !block.includes("\n");

  return !/\[|@|:\/\/|www\./iu.test(block);
}

function sparsePictures(parts: ReadonlyArray<string>, length: number): boolean {
  if (parts.length > SEPARATE_PARTS_MAX) return false;

  let pictures = 0;
  for (const block of parts) {
    if (!independentBlock(block)) return false;
    if (block.startsWith("![")) pictures += block.length;
  }

  return pictures * 2 < length;
}

export function noteMarkdown(source: string, beside: BesideNote): string {
  if (!/[<[\t]|%%/u.test(source)) return source;

  if (source.includes("![") && !/[<\r\t\uFEFF]|%%/u.test(source)) {
    const parts = source.split(/(\n{2,})/u, SEPARATE_PARTS_MAX + 1);
    if (sparsePictures(parts, source.length)) {
      return parts
        .map((block) => (block.startsWith("![") ? rendered(block, beside) : block))
        .join("");
    }
  }

  return rendered(source, beside);
}

function rendered(source: string, beside: BesideNote): string {
  const markdown = source.includes("\t") ? spacedIndents(source, literalLines(source)) : source;
  const { nodes, definition } = markdownTree(markdown);
  const parts: Array<string> = [];
  let cursor = 0;

  for (const node of nodes) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || start < cursor) continue;

    const raw = markdown.slice(start, end);
    let replacement: string;
    if (node.type === "image" || node.type === "imageReference") {
      const image = imageOf(node, definition);
      if (image === null) continue;
      const title = image.title ?? definition(node.identifier ?? "")?.title ?? null;
      replacement = noteImage({ ...image, title }, beside);
    } else if (node.type === "link" || node.type === "linkReference") {
      if (isReadableUrl(destinationOf(node, definition, "link") ?? "")) continue;
      replacement = plainMarkdown(collapsed(labelText(node)));
    } else if (node.type === "definition") {
      if (isReadableUrl(node.url ?? "")) continue;
      replacement = plainMarkdown(raw);
    } else if (node.type === "html") {
      replacement = plainMarkdown(raw);
    } else if (node.type === "text") {
      replacement = noteSyntax(raw.replaceAll(/(?<!\\)((?:\\\\)*)\\?</gu, "$1&lt;"));
    } else if (node.type === "code" || node.type === "inlineCode") {
      replacement = raw;
    } else {
      continue;
    }

    parts.push(noteSyntax(markdown.slice(cursor, start)), replacement);
    cursor = end;
  }

  parts.push(noteSyntax(markdown.slice(cursor)));
  return joinNoteParts(parts);
}

function noteSyntax(text: string): string {
  return text.replaceAll(
    /(?<!\\)((?:\\\\)*)\\?(!(?=\[)|\[\[|%{2,})/gu,
    (_, escaped: string, marks: string) =>
      escaped + marks.replaceAll(/./gu, (mark) => `&#${String(mark.codePointAt(0))};`),
  );
}
