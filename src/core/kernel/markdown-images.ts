import remarkParse from "remark-parse";
import { unified } from "unified";
import { z } from "zod";

import { collapsed } from "../contract/format.ts";
import { GFM_PLUGINS } from "../contract/gfm-markdown.ts";
import { escapeInline } from "./markdown-escape.ts";

interface Offset {
  readonly offset?: number | undefined;
}

interface MarkdownNode {
  readonly type: string;
  readonly position?: { readonly start: Offset; readonly end: Offset } | undefined;
  readonly children?: readonly MarkdownNode[] | undefined;
  readonly url?: string | undefined;
  readonly alt?: string | null | undefined;
  readonly title?: string | null | undefined;
  readonly identifier?: string | undefined;
}

export const MarkdownImageSchema = z
  .object({
    start: z.number(),
    end: z.number(),
    destination: z.string(),
    alt: z.string(),
    title: z.string().nullable(),
  })
  .readonly();

export type MarkdownImage = z.infer<typeof MarkdownImageSchema>;

const PROCESSOR = unified().use(remarkParse).use(GFM_PLUGINS);

const TITLE_SPECIALS = /["\\]/gu;

const ESCAPE_STARTS = ["\\", "&"] as const;

export function mayHoldDestination(markdown: string, prefix: string): boolean {
  return markdown.includes(prefix) || ESCAPE_STARTS.some((start) => markdown.includes(start));
}

function walk(root: Readonly<MarkdownNode>): MarkdownNode[] {
  const found: MarkdownNode[] = [];
  const pending: MarkdownNode[] = [root];

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    found.push(node);
    pending.push(...(node.children ?? []).toReversed());
  }

  return found;
}

type Definition = (identifier: string) => MarkdownNode | undefined;

function definitionsOf(nodes: readonly MarkdownNode[]): Definition {
  const definitions = new Map<string, MarkdownNode>();
  for (const node of nodes) {
    if (
      node.type === "definition" &&
      node.identifier !== undefined &&
      !definitions.has(node.identifier)
    ) {
      definitions.set(node.identifier, node);
    }
  }
  return (identifier) => definitions.get(identifier);
}

function destinationOf(
  node: Readonly<MarkdownNode>,
  definition: Definition,
  direct: string,
): string | undefined {
  return node.type === direct ? node.url : definition(node.identifier ?? "")?.url;
}

function imageOf(node: Readonly<MarkdownNode>, definition: Definition): MarkdownImage | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  const destination = destinationOf(node, definition, "image");

  if (start === undefined || end === undefined || destination === undefined) return null;

  return { start, end, destination, alt: node.alt ?? "", title: node.title ?? null };
}

interface MarkdownScan {
  readonly images: readonly MarkdownImage[];
  readonly links: readonly string[];
}

export const NOTHING_SCANNED: MarkdownScan = { images: [], links: [] };

export function scanMarkdown(markdown: string, wantsLinks: boolean): MarkdownScan {
  if (!wantsLinks && !markdown.includes("![")) return NOTHING_SCANNED;

  const nodes = walk(PROCESSOR.parse(markdown));
  const definition = definitionsOf(nodes);

  return {
    images: nodes
      .filter(({ type }) => type === "image" || type === "imageReference")
      .map((node) => imageOf(node, definition))
      .filter((image) => image !== null),
    links: wantsLinks
      ? nodes
          .filter(({ type }) => type === "link" || type === "linkReference")
          .flatMap((node) => destinationOf(node, definition, "link") ?? [])
      : [],
  };
}

export function altText(alt: string): string {
  return escapeInline(collapsed(alt));
}

function resourceLink(label: string, destination: string, title: string | null): string {
  const hint =
    title === null ? "" : ` "${title.replaceAll(/\s+/gu, " ").replaceAll(TITLE_SPECIALS, "\\$&")}"`;
  return `[${label}](${destination}${hint})`;
}

export function inlineImage(image: Readonly<MarkdownImage>, destination: string): string {
  return `!${resourceLink(altText(image.alt), destination, image.title)}`;
}

export interface Edit {
  readonly image: MarkdownImage;
  readonly text: string;
}

export function rewriteImages(markdown: string, edits: readonly Edit[]): string {
  let rewritten = markdown;

  for (const { image, text } of edits.toSorted((a, b) => b.image.start - a.image.start)) {
    rewritten = rewritten.slice(0, image.start) + text + rewritten.slice(image.end);
  }

  return rewritten;
}

type BesideNote = (destination: string) => string | null | undefined;

function noteImage(image: Readonly<MarkdownImage>, beside: BesideNote): string {
  const name = beside(image.destination);
  if (name === null) return "";
  if (name !== undefined) return inlineImage(image, name);

  const url = image.destination
    .replaceAll("&", "&amp;")
    .replaceAll(/[<>\\\s]/gu, encodeURIComponent);
  const label = altText(image.alt || image.destination).replaceAll("%", "\\%");
  return resourceLink(label, `<${url}>`, image.title);
}

export function noteMarkdown(markdown: string, beside: BesideNote): string {
  if (!/(?:<|!\[|\[\[|%%)/u.test(markdown)) return markdown;

  const nodes = walk(PROCESSOR.parse(markdown));
  const definition = definitionsOf(nodes);
  const parts: string[] = [];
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
    } else if (node.type === "html" || node.type === "text") {
      replacement = noteSyntax(raw.replaceAll("<", "&lt;"));
    } else if (node.type === "code" || node.type === "inlineCode") {
      replacement = raw;
    } else {
      continue;
    }

    parts.push(noteSyntax(markdown.slice(cursor, start)), replacement);
    cursor = end;
  }

  return parts.join("") + noteSyntax(markdown.slice(cursor));
}

function noteSyntax(text: string): string {
  return text
    .replaceAll(/!(?=\[|!|$)/gu, "&#33;")
    .replaceAll("[[", "&#91;&#91;")
    .replaceAll(/%{2,}/gu, (marks) => "&#37;".repeat(marks.length));
}
