import remarkParse from "remark-parse";
import { unified } from "unified";
import { z } from "zod";

import { CANONICAL_NUMBER_SOURCE } from "../contract/canonical-number.ts";
import {
  FILE_ROUTE,
  IMAGE_EXTENSION_NAMES,
  IMAGE_STEM,
  itemFilesPrefix,
} from "../contract/file-keys.ts";
import { collapsed } from "../contract/format.ts";
import { GFM_PLUGINS } from "../contract/gfm-markdown.ts";
import { escapeInline } from "./markdown-escape.ts";

interface Offset {
  readonly line?: number | undefined;
  readonly offset?: number | undefined;
}

export interface MarkdownNode {
  readonly type: string;
  readonly value?: string | undefined;
  readonly position?: { readonly start: Offset; readonly end: Offset } | undefined;
  readonly children?: ReadonlyArray<MarkdownNode> | undefined;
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

function walk(root: Readonly<MarkdownNode>): Array<MarkdownNode> {
  const found: Array<MarkdownNode> = [];
  const pending: Array<MarkdownNode> = [root];

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    found.push(node);
    pending.push(...(node.children ?? []).toReversed());
  }

  return found;
}

type Definition = (identifier: string) => MarkdownNode | undefined;

function definitionsOf(nodes: ReadonlyArray<MarkdownNode>): Definition {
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

export function destinationOf(
  node: Readonly<MarkdownNode>,
  definition: Definition,
  direct: string,
): string | undefined {
  return node.type === direct ? node.url : definition(node.identifier ?? "")?.url;
}

export function imageOf(
  node: Readonly<MarkdownNode>,
  definition: Definition,
): MarkdownImage | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  const destination = destinationOf(node, definition, "image");

  if (start === undefined || end === undefined || destination === undefined) return null;

  return { start, end, destination, alt: node.alt ?? "", title: node.title ?? null };
}

interface MarkdownScan {
  readonly images: ReadonlyArray<MarkdownImage>;
  readonly links: ReadonlyArray<string>;
}

export const NOTHING_SCANNED: MarkdownScan = { images: [], links: [] };

export function markdownTree(markdown: string) {
  const nodes = walk(PROCESSOR.parse(markdown));
  const definition = definitionsOf(nodes);
  return { nodes, definition };
}

export function scanMarkdown(markdown: string, wantsLinks: boolean): MarkdownScan {
  if (!wantsLinks && !markdown.includes("![")) return NOTHING_SCANNED;

  const { nodes, definition } = markdownTree(markdown);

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

export function resourceLink(label: string, destination: string, title: string | null): string {
  const hint =
    title === null
      ? ""
      : ` "${title.replaceAll(/\s+/gu, " ").replaceAll(TITLE_SPECIALS, String.raw`\$&`)}"`;
  return `[${label}](${destination}${hint})`;
}

export function inlineImage(image: Readonly<MarkdownImage>, destination: string): string {
  return `!${resourceLink(altText(image.alt), destination, image.title)}`;
}

export function withoutImageAttempts(text: string, itemId: number): string {
  const ownRoute = new RegExp(
    `(!\\[(?:[^\\]\\\\]|\\\\.)*\\]\\(${FILE_ROUTE}${itemFilesPrefix(itemId)}${IMAGE_STEM})${CANONICAL_NUMBER_SOURCE}-[0-9]+-(?=[0-9]+\\.(?:${IMAGE_EXTENSION_NAMES})[ )])`,
    "gu",
  );

  return text.replaceAll(ownRoute, "$1");
}

export interface Edit {
  readonly image: MarkdownImage;
  readonly text: string;
}

export function offsetAfter(edits: ReadonlyArray<Edit>, offset: number): number {
  return edits.reduce(
    (moved, { image, text }) =>
      image.end <= offset ? moved + text.length - (image.end - image.start) : moved,
    offset,
  );
}

export function rewriteImages(markdown: string, edits: ReadonlyArray<Edit>): string {
  let rewritten = markdown;

  for (const { image, text } of edits.toSorted((a, b) => b.image.start - a.image.start)) {
    rewritten = rewritten.slice(0, image.start) + text + rewritten.slice(image.end);
  }

  return rewritten;
}
