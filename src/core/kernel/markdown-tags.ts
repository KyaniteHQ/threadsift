import { collapsed } from "../contract/format.ts";
import { plainMarkdown } from "./markdown-escape.ts";
import { markdownTree } from "./markdown-images.ts";
import type { MarkdownNode } from "./markdown-images.ts";

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const ANY_TAG = /<(?:br|su[bp]|svg)\b/iu;

const BREAK = /^<br\s*\/?>$/iu;

const OPEN_TAG = /^<[a-z][^>]*(?<!\/)>$/iu;

const SCRIPTS = [
  {
    open: /^<sup>$/iu,
    close: /^<\/sup>$/iu,
    letters: lettersOf(
      "0123456789abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW",
      "⁰¹²³⁴⁵⁶⁷⁸⁹ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ",
    ),
  },
  {
    open: /^<sub>$/iu,
    close: /^<\/sub>$/iu,
    letters: lettersOf("0123456789aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"),
  },
];

const LONG_WORD = /\p{L}{4}/u;

const SCRIPT_BEFORE = /(?:<\/su[bp]>|[²³¹⁰-ₜᴬ-ᵪ_~])$/iu;

const SCRIPT_AFTER = /^(?:<su[bp]>|[²³¹⁰-ₜᴬ-ᵪ_~])/iu;

const LINK_OR_ESCAPE = /<a[\s>]|\\/iu;

const WORD = /(?:(?!\]\()\S)+/gu;

const ADDRESS = /:\/\/|www\.|@/iu;

const BLOCKS = new Set(["paragraph", "heading", "tableCell"]);

const EMPHASIS = new Set(["delete", "emphasis", "strong"]);

function lettersOf(plain: string, script: string): ReadonlyMap<string, string> {
  const shown = Array.from(script);

  return new Map(Array.from(plain, (letter, at) => [letter, shown[at] ?? letter]));
}

function startOf(node: MarkdownNode | undefined): number {
  return node?.position?.start.offset ?? 0;
}

function endOf(node: MarkdownNode | undefined): number {
  return node?.position?.end.offset ?? 0;
}

function isTag(node: MarkdownNode | undefined, tag: RegExp): boolean {
  return node?.type === "html" && tag.test(node.value ?? "");
}

function scriptsInAddresses(markdown: string): ReadonlySet<number> {
  return new Set(
    [...markdown.matchAll(WORD)]
      .filter(([word]) => ADDRESS.test(word))
      .flatMap(({ 0: word, index }) =>
        [...word.matchAll(/<su[bp]>/giu)].map((tag) => index + tag.index),
      ),
  );
}

function scriptText(nodes: ReadonlyArray<MarkdownNode>, source: string): string | null {
  const [open, text, close] = nodes;
  const script = SCRIPTS.find((other) => isTag(open, other.open) && isTag(close, other.close));
  const shown = Array.from(source, (letter) => script?.letters.get(letter) ?? null);

  return source === "" || text?.type !== "text" || LONG_WORD.test(source) || shown.includes(null)
    ? null
    : shown.join("");
}

function labelOf(nodes: ReadonlyArray<MarkdownNode>, open: RegExp): string {
  const [tag, text, close] = nodes;

  return isTag(tag, open) && text?.type === "text" && isTag(close, /^<\//u)
    ? collapsed(text.value ?? "")
    : "";
}

function drawingText(nodes: ReadonlyArray<MarkdownNode>): string | null {
  const parts = nodes.filter(({ value = "" }) => value.trim() !== "");
  const title = labelOf(parts, /^<title\b/iu);
  const description = labelOf(title === "" ? parts : parts.slice(3), /^<desc\b/iu);
  const shown = [title, description].filter((label) => label !== "");
  const text = shown.join(": ");

  return /[\p{L}\p{N}]/u.test(text) && !ADDRESS.test(text) ? plainMarkdown(text) : null;
}

function editsIn(markdown: string): ReadonlyArray<Edit> {
  const { nodes } = markdownTree(markdown);
  const inAddress = scriptsInAddresses(markdown);
  const insideMarks = new Set<number>();
  const outsideMarks = new Set<number>();
  const edits: Array<Edit> = [];

  let block: MarkdownNode | undefined;
  let depth = 0;
  let done = 0;

  const scriptAt = (at: number): Edit | null => {
    const start = startOf(nodes[at]);
    const end = endOf(nodes[at + 2]);
    const before = markdown.slice(Math.max(0, start - 6), start);
    const after = markdown.slice(end, end + 6);

    const isClear = [
      !inAddress.has(start),
      !SCRIPT_BEFORE.test(before),
      !SCRIPT_AFTER.test(after),
      !before.endsWith("*") || insideMarks.has(start) || outsideMarks.has(start),
      !after.startsWith("*") || insideMarks.has(end) || outsideMarks.has(end),
    ].every(Boolean);

    const source = markdown.slice(endOf(nodes[at]), startOf(nodes[at + 2]));
    const text = isClear ? scriptText(nodes.slice(at, at + 3), source) : null;

    return text === null ? null : { start, end, text };
  };

  const drawingAt = (at: number): Edit | null => {
    if (!isTag(nodes[at], /^<svg\b/iu)) return null;

    let to = at + 1;

    while (["html", "text"].includes(nodes[to]?.type ?? "") && !isTag(nodes[to], /^<\/?svg\b/iu)) {
      to += 1;
    }

    const start = startOf(nodes[at]);
    const end = endOf(nodes[to]);

    const isClear = [
      isTag(nodes[to], /^<\/svg/iu),
      end <= endOf(block),
      block?.type !== "heading",
      !LINK_OR_ESCAPE.test(markdown.slice(start, end)),
      (markdown.slice(Math.max(0, start - 1), start) + markdown.slice(end, end + 1)).trim() === "",
    ].every(Boolean);

    const text = isClear ? drawingText(nodes.slice(at + 1, to)) : null;

    return text === null ? null : { start, end, text };
  };

  for (const [at, node] of nodes.entries()) {
    const start = startOf(node);
    const end = endOf(node);

    if (BLOCKS.has(node.type)) {
      block = node;
      depth = 0;
    } else if (EMPHASIS.has(node.type)) {
      insideMarks.add(startOf(node.children?.at(0))).add(endOf(node.children?.at(-1)));
      outsideMarks.add(start).add(end);
    }

    if (start < done) continue;

    if (isTag(node, BREAK)) {
      const isInCell = block?.type === "tableCell" && end <= endOf(block);
      const isClear = depth === 0 && !insideMarks.has(start) && !insideMarks.has(end);

      if (isInCell && isClear) edits.push({ start, end, text: " " });
    } else if (isTag(node, /^<\//u)) {
      depth = Math.max(0, depth - 1);
    } else if (isTag(node, OPEN_TAG)) {
      const edit = depth === 0 ? (scriptAt(at) ?? drawingAt(at)) : null;

      if (edit === null) {
        depth += 1;
      } else {
        edits.push(edit);
        done = edit.end;
      }
    }
  }

  return edits;
}

export function withoutTags(markdown: string): string {
  if (!ANY_TAG.test(markdown)) return markdown;

  let from = 0;

  const parts = editsIn(markdown).map(({ start, end, text }) => {
    const before = markdown.slice(from, start);

    from = end;

    return before + text;
  });

  return parts.join("") + markdown.slice(from);
}
