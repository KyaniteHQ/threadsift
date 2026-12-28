import { markdownTree } from "../../../core/kernel/markdown-images.ts";
import type { MarkdownNode } from "../../../core/kernel/markdown-images.ts";

export const LINE_BREAK = /\r\n|[\r\n\u2028\u2029]/u;

const FENCE = /^(?:`{3,}|~{3,})/u;

interface HtmlBlock {
  readonly start: Readonly<RegExp>;
  readonly closer: (tag: string) => string;
}

const HTML_BLOCKS: ReadonlyArray<HtmlBlock> = [
  { start: /^<(script|pre|style|textarea)(?:[\s>]|$)/iu, closer: (tag) => `</${tag}>` },
  { start: /^<!--/u, closer: () => "-->" },
  { start: /^<\?/u, closer: () => "?>" },
  { start: /^<!\[CDATA\[/u, closer: () => "]]>" },
  { start: /^<![A-Z]/iu, closer: () => ">" },
];

const MAY_STAY_OPEN = /`{3}|~{3}|</u;

const NEXT_PART = "\n\nnext";

function closerOf({ type, position }: Readonly<MarkdownNode>, text: string): string | null {
  const block = text.slice(position?.start.offset ?? 0).trimStart();

  if (type === "code") return FENCE.exec(block)?.[0] ?? null;

  for (const { start, closer } of HTML_BLOCKS) {
    const match = type === "html" ? start.exec(block) : null;

    if (match !== null) return closer(match[1] ?? "");
  }

  return null;
}

export function closedBlocks(text: string): string {
  if (!MAY_STAY_OPEN.test(text)) return text;

  const [root] = markdownTree(text + NEXT_PART).nodes;
  const last = root?.children?.at(-1);
  const closer = last === undefined ? null : closerOf(last, text);

  return closer === null ? text : `${text}\n${closer}`;
}
