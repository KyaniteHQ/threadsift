import { collapsed } from "../contract/format.ts";
import { plainMarkdown } from "./markdown-escape.ts";
import { markdownTree } from "./markdown-images.ts";
import type { MarkdownNode } from "./markdown-images.ts";

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const ANY_TAG = /<(?:br|svg)\b/iu;

const BREAK = /^<br\s*\/?>$/iu;

const OPEN_TAG = /^<[a-z][^>]*(?<!\/)>$/iu;

const CLOSE_TAG = /^<\//u;

const DRAWING = /^<svg(?:\s[^>]*)?(?<!\/)>$/iu;

const DRAWING_TAG = /^<\/?svg[\s/>]/iu;

const DRAWING_END = /^<\/svg\s*>$/iu;

const LABEL = /^<(?<name>title|desc)(?:\s[^>]*)?>$/iu;

const TEXT_TAG = /^<\/?(?:title|desc|text|tspan|textpath|style)[\s>]/iu;

const LINK_OR_ESCAPE = /<a[\s>]|\\/iu;

const BLOCKS = new Set(["paragraph", "heading", "tableCell"]);

const EMPHASIS = new Set(["delete", "emphasis", "strong"]);

function startOf(node: MarkdownNode | undefined): number {
  return node?.position?.start.offset ?? 0;
}

function endOf(node: MarkdownNode | undefined): number {
  return node?.position?.end.offset ?? 0;
}

function isTag(node: MarkdownNode | undefined, tag: RegExp): boolean {
  return node?.type === "html" && tag.test(node.value ?? "");
}

function drawingText(nodes: ReadonlyArray<MarkdownNode>): string | null {
  const labels = new Map<string, string>();
  let depth = 0;
  let tag: MarkdownNode | undefined;

  for (const [at, node] of nodes.entries()) {
    const value = collapsed(node.value ?? "");
    const name = LABEL.exec(tag?.value ?? "")?.groups?.["name"]?.toLowerCase();

    if (node.type === "text" && value !== "") {
      if (!isTag(tag, TEXT_TAG)) return null;

      if (name !== undefined) {
        const isOwn = depth === 1 && isTag(nodes[at + 1], CLOSE_TAG) && !labels.has(name);

        if (!isOwn) return null;

        labels.set(name, value);
      }
    }

    if (node.type === "html") tag = node;

    if (isTag(node, CLOSE_TAG)) depth -= 1;
    else if (isTag(node, OPEN_TAG)) depth += 1;
  }

  const shown = [labels.get("title"), labels.get("desc")].filter((label) => label !== undefined);

  return shown.length === 0 ? null : plainMarkdown(shown.join(": "));
}

function drawingAt(
  markdown: string,
  nodes: ReadonlyArray<MarkdownNode>,
  at: number,
  block: MarkdownNode | undefined,
): Edit | null {
  let to = at + 1;

  while (["html", "text"].includes(nodes[to]?.type ?? "") && !isTag(nodes[to], DRAWING_TAG)) {
    to += 1;
  }

  const start = startOf(nodes[at]);
  const end = endOf(nodes[to]);

  const isClear = [
    isTag(nodes[to], DRAWING_END),
    end <= endOf(block),
    block?.type !== "heading",
    !LINK_OR_ESCAPE.test(markdown.slice(start, end)),
    (markdown.slice(Math.max(0, start - 1), start) + markdown.slice(end, end + 1)).trim() === "",
  ].every(Boolean);

  const text = isClear ? drawingText(nodes.slice(at + 1, to)) : null;

  return text === null ? null : { start, end, text };
}

function edited(markdown: string, edits: ReadonlyArray<Edit>): string {
  let from = 0;

  const parts = edits.map(({ start, end, text }) => {
    const before = markdown.slice(from, start);

    from = end;

    return before + text;
  });

  return parts.join("") + markdown.slice(from);
}

function shapeOf(nodes: ReadonlyArray<MarkdownNode>): string {
  return JSON.stringify(
    nodes.flatMap(({ type, value, url, alt, title, identifier }) =>
      type === "text" ? [] : [[type, value, url, alt, title, identifier]],
    ),
  );
}

export function withoutTags(markdown: string): string {
  if (!ANY_TAG.test(markdown)) return markdown;

  const { nodes } = markdownTree(markdown);
  const edits: Array<Edit> = [];
  const kept: Array<MarkdownNode> = [];
  const markEdges = new Set<MarkdownNode | undefined>();

  let block: MarkdownNode | undefined;
  let depth = 0;
  let done = 0;

  for (const [at, node] of nodes.entries()) {
    const start = startOf(node);
    const end = endOf(node);

    if (BLOCKS.has(node.type)) {
      block = node;
      depth = 0;
    } else if (EMPHASIS.has(node.type)) {
      markEdges.add(node.children?.at(0)).add(node.children?.at(-1));
    }

    if (start < done) continue;

    const isCellBreak =
      isTag(node, BREAK) && block?.type === "tableCell" && end <= endOf(block) && depth === 0;

    const edit =
      isCellBreak && !markEdges.has(node)
        ? { start, end, text: " " }
        : isTag(node, DRAWING) && depth === 0
          ? drawingAt(markdown, nodes, at, block)
          : null;

    if (edit !== null) {
      edits.push(edit);
      done = edit.end;
      continue;
    }

    kept.push(node);

    if (isTag(node, CLOSE_TAG)) depth = Math.max(0, depth - 1);
    else if (isTag(node, OPEN_TAG) && !isTag(node, BREAK)) depth += 1;
  }

  if (edits.length === 0) return markdown;

  const shown = edited(markdown, edits);

  return shapeOf(markdownTree(shown).nodes) === shapeOf(kept) ? shown : markdown;
}
