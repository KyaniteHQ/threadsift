import { TEXT, projectTree } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { LEAD_PICTURE_CLASS } from "./text-class.ts";

const SHORT_LINE = 80;

const SENTENCE_END = /[.!?:…。！？：][\p{Pe}\p{Pf}"']*$/u;

function shownIn(node: Readonly<HastNode>): ReadonlyArray<HastNode> {
  return (node.children ?? []).filter(
    (child) => child.type === "element" || (child.value ?? "").trim() !== "",
  );
}

function isBarePicture(block: Readonly<HastNode>, url: string): boolean {
  const [picture, ...others] = shownIn(block);
  const { src, title, dataHighlights } = picture?.properties ?? {};

  return (
    block.tagName === "p" &&
    others.length === 0 &&
    picture?.tagName === "img" &&
    src === url &&
    TEXT.parse(title) === "" &&
    dataHighlights === undefined
  );
}

function mayBeCaption(block: Readonly<HastNode>): boolean {
  if (block.tagName !== "p") return false;

  const [first, ...others] = shownIn(block);
  const { text } = projectTree(block);

  return (
    (others.length === 0 && first?.tagName === "em") ||
    text.length <= SHORT_LINE ||
    !SENTENCE_END.test(text)
  );
}

export function rehypeLeadPicture(url: string) {
  return (tree: Readonly<HastNode>): HastNode => {
    const [lead, next] = shownIn(tree);

    if (lead === undefined || next === undefined) return tree;

    if (!isBarePicture(lead, url) || mayBeCaption(next)) return tree;

    const marked = { ...lead, properties: { ...lead.properties, className: LEAD_PICTURE_CLASS } };

    return {
      ...tree,
      children: (tree.children ?? []).map((block) => (block === lead ? marked : block)),
    };
  };
}
