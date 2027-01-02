import { z } from "zod";

import { unitIndexAt } from "./code-points.ts";
import { FORMULA, rehypeFormulas } from "./formulas.ts";
import type { Source } from "./item-contract.ts";
import { postMarkdown } from "./pasted-text-contract.ts";
import { TEXT, projectText, projectTree, textTree } from "./text-projection.ts";
import type { HastNode, Piece } from "./text-projection.ts";
import { treeNodes } from "./tree-nodes.ts";

interface Formula {
  readonly from: number;
  readonly to: number;
  readonly exact: string;
}

interface ReadText {
  readonly text: string;
  readonly formulas: ReadonlyArray<Formula>;
}

interface QuotedTexts {
  readonly source: Source;
  readonly postText: string | null;
  readonly comments: ReadonlyArray<
    | { readonly kind: "comment"; readonly id: string; readonly body: string }
    | { readonly kind: "stub" | "more"; readonly id: string }
  >;
}

export type ExactQuote = (commentId: string | null, shown: string, start: number | null) => string;

const MAY_HOLD = /\$[^]*\$/u;

export const mayHoldFormula = (text: string): boolean => MAY_HOLD.test(text);

const SIGNS = /^(?<opening>\$+\s?).*?(?<closing>\s?\$+)$/su;

const SPACES = /\s+/gu;

export function exactFormula(shown: string, tex: string): string {
  const { opening = "", closing = "" } = SIGNS.exec(shown)?.groups ?? {};

  return `${opening}${tex.trim()}${closing}`.replaceAll(SPACES, " ");
}

const OffsetsSchema = z.tuple([z.number(), z.number()]);

const treeOf = (markdown: string): HastNode =>
  rehypeFormulas()(textTree(markdown), { value: markdown });

function readText(markdown: string): ReadText {
  const tree = treeOf(markdown);
  const { text, pieces } = projectTree(tree);
  const placed = Map.groupBy(pieces, ({ node }) => node);
  const formulas: Array<Formula> = [];
  let points = 0;
  let units = 0;

  const unitsAt = (at: number): number => {
    units = unitIndexAt(text, at - points, units) ?? text.length;
    points = at;

    return units;
  };

  for (const formula of treeNodes(tree).filter(({ tagName }) => tagName === FORMULA)) {
    const own = treeNodes<HastNode>(formula).flatMap(
      (node): ReadonlyArray<Piece> => placed.get(node) ?? [],
    );
    const first = own.at(0);
    const last = own.at(-1);

    if (first !== undefined && last !== undefined) {
      const from = unitsAt(first.at);
      const to = unitsAt(last.at + last.length);

      formulas.push({
        from,
        to,
        exact: exactFormula(text.slice(from, to), TEXT.parse(formula.properties?.dataTex)),
      });
    }
  }

  return { text, formulas };
}

const FIRST_STAND_IN = 0xf_00_00;

const STAND_IN = /\$([\u{F0000}-\u{FFFFD}])\$/gu;

const PRIVATE = /[\u{F0000}-\u{FFFFD}]/u;

export function readAroundFormulas(markdown: string, read: (markdown: string) => string): string {
  if (!MAY_HOLD.test(markdown) || PRIVATE.test(markdown)) return read(markdown);

  const formulas = treeNodes(treeOf(markdown))
    .filter(({ tagName }) => tagName === FORMULA)
    .map(({ properties }) => ({
      offsets: OffsetsSchema.parse(properties?.dataOffsets),
      tex: TEXT.parse(properties?.dataTex),
    }))
    .toSorted((one, other) => one.offsets[0] - other.offsets[0]);

  const parts: Array<string> = [];
  let at = 0;

  formulas.forEach(({ offsets: [from, to] }, index) => {
    parts.push(markdown.slice(at, from), `$${String.fromCodePoint(FIRST_STAND_IN + index)}$`);
    at = to;
  });

  return read([...parts, markdown.slice(at)].join("")).replaceAll(STAND_IN, (sign) => {
    const formula = formulas[(sign.codePointAt(1) ?? 0) - FIRST_STAND_IN];

    return formula === undefined
      ? sign
      : exactFormula(markdown.slice(...formula.offsets), formula.tex);
  });
}

function exactBetween({ text, formulas }: ReadText, from: number, to: number): string {
  const parts: Array<string> = [];
  let at = from;

  for (const formula of formulas) {
    if (formula.from >= from && formula.to <= to) {
      parts.push(text.slice(at, formula.from), formula.exact);
      at = formula.to;
    }
  }

  return [...parts, text.slice(at, to)].join("");
}

export function exactText(markdown: string): string {
  if (!MAY_HOLD.test(markdown)) return projectText(markdown);

  const read = readText(markdown);

  return exactBetween(read, 0, read.text.length);
}

export function exactQuotes({ source, postText, comments }: QuotedTexts): ExactQuote {
  const texts = new Map<string | null, ReadText | null>();

  const markdownOf = (commentId: string | null): string | null => {
    if (commentId === null) return postText === null ? null : postMarkdown(source, postText);

    const comment = comments.find(({ id }) => id === commentId);

    return comment?.kind === "comment" ? comment.body : null;
  };

  const textOf = (commentId: string | null): ReadText | null => {
    const known = texts.get(commentId);

    if (known !== undefined) return known;

    const markdown = markdownOf(commentId);
    const read = markdown === null ? null : readText(markdown);

    texts.set(commentId, read);

    return read;
  };

  return (commentId, shown, start) => {
    if (start === null || (commentId === null && source === "x") || !MAY_HOLD.test(shown)) {
      return shown;
    }

    const read = textOf(commentId);
    const from = read === null ? null : unitIndexAt(read.text, start);

    return read === null || from === null || !read.text.startsWith(shown, from)
      ? shown
      : exactBetween(read, from, from + shown.length);
  };
}
