import {
  drawingWords,
  drawnTagPairs,
  isBreakTag,
  isDrawnTag,
} from "../../../src/core/contract/drawn-tags.ts";
import { FORMULA } from "../../../src/core/contract/formulas.ts";
import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { hidden } from "./callouts.ts";
import { textOf } from "./ReaderLink.tsx";

export const CELL_BREAK = "cell-break";

export const DRAWING = "drawing";

export const DRAWING_DESCRIPTION = "drawing-description";

const MAY_DRAW = /<(?:sup|sub|br|svg)\b/iu;

const NOT_MARKUP = /<(?:!|\?|script\b|style\b|textarea\b)/iu;

const TAGS = /(<\/?[a-z](?:[^<>"']|"[^"<]*"|'[^'<]*')*>)/iu;

const CELLS: ReadonlySet<string | undefined> = new Set(["td", "th"]);

type Nodes = ReadonlyArray<HastNode>;

const element = (tagName: string, children: Nodes): HastNode => ({
  type: "element",
  tagName,
  properties: {},
  children,
});

const tagOf = ({ type, value = "" }: Readonly<HastNode>): string | null =>
  type === "raw" ? value : null;

function cutAtTags(node: Readonly<HastNode>): Nodes {
  const tag = tagOf(node);

  if (tag === null || isDrawnTag(tag) || !MAY_DRAW.test(tag) || NOT_MARKUP.test(tag)) return [node];

  return tag.split(TAGS).flatMap((value) => (value === "" ? [] : [{ type: "raw", value }]));
}

function drawing(nodes: Nodes): HastNode {
  const children: Array<HastNode> = [];
  let shown = 0;
  let from = 0;

  for (const words of drawingWords(nodes.map((node) => tagOf(node)))) {
    const text = nodes.slice(words.from, words.to);

    if (text.every((node) => textOf(node).trim() === "")) continue;

    children.push(
      ...hidden(nodes.slice(from, words.from)),
      ...(shown === 0 ? text : [element(DRAWING_DESCRIPTION, text)]),
    );
    shown += 1;
    from = words.to;
  }

  return element(DRAWING, [...children, ...hidden(nodes.slice(from))]);
}

function drawnIn(written: Nodes, inCell: boolean): Nodes {
  const nodes = written.flatMap((node) => cutAtTags(node));
  const pairs = drawnTagPairs(nodes.map((node) => tagOf(node)));

  const between = (from: number, to: number): Nodes => {
    const drawn: Array<HastNode> = [];

    for (let at = from; at < to; at += 1) {
      const pair = pairs.get(at);
      const [node] = nodes.slice(at, at + 1);

      if (node === undefined) continue;

      if (pair === undefined) {
        drawn.push(
          inCell && isBreakTag(tagOf(node) ?? "")
            ? element(CELL_BREAK, hidden([node]))
            : visited(node, inCell),
        );
        continue;
      }

      const { name, end } = pair;

      drawn.push(
        name === "svg"
          ? drawing(nodes.slice(at, end + 1))
          : element(name, [
              ...hidden([node]),
              ...between(at + 1, end),
              ...hidden(nodes.slice(end, end + 1)),
            ]),
      );
      at = end;
    }

    return drawn;
  };

  return between(0, nodes.length);
}

function visited(node: Readonly<HastNode>, inCell: boolean): HastNode {
  return node.children === undefined || node.tagName === FORMULA
    ? node
    : { ...node, children: drawnIn(node.children, inCell || CELLS.has(node.tagName)) };
}

export function rehypeRaisedText() {
  return (tree: Readonly<HastNode>, file: Readonly<{ value: unknown }>): HastNode =>
    MAY_DRAW.test(TEXT.parse(file.value)) ? visited(tree, false) : tree;
}
