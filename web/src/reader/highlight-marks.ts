import type { PluggableList } from "unified";

import { unitIndexAt } from "../../../src/core/contract/code-points.ts";
import { isImageRouteOf } from "../../../src/core/contract/file-keys.ts";
import { TEXT, imageText, projectTree } from "../../../src/core/contract/text-projection.ts";
import type { HastNode, Piece } from "../../../src/core/contract/text-projection.ts";
import { rehypeCallouts } from "./callouts.ts";
import { rehypeFormulas } from "./formulas.ts";
import { rehypeHeadingLinks } from "./heading-links.ts";
import { idsAttribute } from "./highlight-ids.ts";
import { rehypeLeadPicture } from "./lead-picture.ts";
import { rehypeDirection } from "./post-direction.ts";
import type { QuoteLines } from "./x-quote-lines.ts";

export interface MarkSpan {
  readonly id: number;
  readonly start: number;
  readonly length: number;
}

interface Cut {
  readonly from: number;
  readonly to: number;
  readonly id: number;
}

type CutsOf = (node: Readonly<HastNode>) => ReadonlyArray<Cut> | undefined;

function textOf(node: Readonly<HastNode>): string {
  return node.tagName === "img" ? imageText(node) : (node.value ?? "");
}

function cutOf(piece: Readonly<Piece>, span: Readonly<MarkSpan>): Cut | null {
  const start = Math.max(piece.at, span.start);
  const end = Math.min(piece.at + piece.length, span.start + span.length);
  const value = textOf(piece.node);

  return start < end
    ? {
        id: span.id,
        from: unitIndexAt(value, start - piece.at, piece.from) ?? value.length,
        to: unitIndexAt(value, end - piece.at, piece.from) ?? value.length,
      }
    : null;
}

function cutsByNode(
  pieces: ReadonlyArray<Piece>,
  spans: ReadonlyArray<MarkSpan>,
): ReadonlyMap<HastNode, ReadonlyArray<Cut>> {
  const cuts = new Map<HastNode, Array<Cut>>();

  for (const piece of pieces) {
    for (const span of spans) {
      const cut = cutOf(piece, span);
      const list = cuts.get(piece.node);

      if (cut === null) continue;

      if (list === undefined) cuts.set(piece.node, [cut]);
      else list.push(cut);
    }
  }

  return cuts;
}

function marked(ids: ReadonlyArray<number>, children: ReadonlyArray<HastNode>): HastNode {
  return {
    type: "element",
    tagName: "mark",
    properties: { dataHighlights: idsAttribute(ids) },
    children,
  };
}

function textSlices(node: Readonly<HastNode>, cuts: ReadonlyArray<Cut>): Array<HastNode> {
  const type = node.type === "element" ? "text" : node.type;
  const value = textOf(node);
  const bounds = [0, value.length, ...cuts.flatMap(({ from, to }) => [from, to])];
  const edges = [...new Set(bounds)].toSorted((a, b) => a - b);

  return edges.slice(1).map((to, at) => {
    const from = edges[at] ?? 0;
    const covering = cuts.flatMap((cut) => (cut.from <= from && to <= cut.to ? [cut.id] : []));
    const text: HastNode = { type, value: value.slice(from, to) };

    return covering.length === 0 ? text : marked(covering, [text]);
  });
}

function isStoredPicture(node: Readonly<HastNode> | undefined, itemId: number | null): boolean {
  return (
    node?.tagName === "img" &&
    itemId !== null &&
    isImageRouteOf(TEXT.parse(node.properties?.src), itemId)
  );
}

function isGapBetweenPictures(
  siblings: ReadonlyArray<HastNode>,
  at: number,
  itemId: number | null,
): boolean {
  return (
    siblings[at]?.type === "text" &&
    (siblings[at]?.value ?? "").trim() === "" &&
    isStoredPicture(siblings[at - 1], itemId) &&
    isStoredPicture(siblings[at + 1], itemId)
  );
}

function slicesOf(
  node: Readonly<HastNode>,
  cuts: ReadonlyArray<Cut>,
  itemId: number | null,
): Array<HastNode> {
  if (node.type === "element") {
    if (isStoredPicture(node, itemId)) {
      return [
        {
          ...node,
          properties: {
            ...node.properties,
            dataHighlights: idsAttribute([...new Set(cuts.map(({ id }) => id))]),
          },
        },
      ];
    }

    return [
      {
        type: "element",
        tagName: "a",
        properties: { href: node.properties?.src },
        children: textSlices(node, cuts),
      },
    ];
  }

  return textSlices(node, cuts);
}

function rewrite(node: Readonly<HastNode>, cutsOf: CutsOf, itemId: number | null): Array<HastNode> {
  const found = cutsOf(node);

  if (found !== undefined) return slicesOf(node, found, itemId);

  if (node.children === undefined) return [node];

  return [
    {
      ...node,
      children: node.children.flatMap((child, at, siblings) =>
        isGapBetweenPictures(siblings, at, itemId) ? [child] : rewrite(child, cutsOf, itemId),
      ),
    },
  ];
}

interface MarkOptions {
  readonly spans: ReadonlyArray<MarkSpan>;
  readonly itemId: number | null;
}

function rehypeMarks({ spans, itemId }: Readonly<MarkOptions>) {
  return (tree: Readonly<HastNode>): HastNode => {
    const cuts = cutsByNode(projectTree(tree).pieces, spans);

    return rewrite(tree, (node) => cuts.get(node), itemId)[0] ?? tree;
  };
}

export function markPlugins(
  spans: ReadonlyArray<MarkSpan>,
  itemId: number | null,
  quotes?: QuoteLines | null,
  headPicture: string | null = null,
): PluggableList {
  const plugins: PluggableList = [rehypeHeadingLinks];
  if (quotes === undefined) plugins.push(rehypeFormulas, rehypeCallouts);
  plugins.push([rehypeDirection, quotes]);
  if (spans.length > 0) plugins.push([rehypeMarks, { spans, itemId }]);
  if (headPicture !== null) plugins.push([rehypeLeadPicture, headPicture]);
  return plugins;
}
