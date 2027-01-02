import { FORMULA } from "../../../src/core/contract/formulas.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { CALLOUT_HEAD } from "./callouts.ts";
import { quoteAt } from "./x-quote-lines.ts";
import type { QuoteLines } from "./x-quote-lines.ts";

const TEXT_BLOCK = /^(?:p|td|th|h[1-6])$/u;

interface DirectedNode {
  readonly node: HastNode;
  readonly text: string;
}

export function rehypeDirection(quotes?: QuoteLines | null) {
  return (tree: Readonly<HastNode>): HastNode => {
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.dir = "auto";
    input.name = "text";
    input.dirName = "direction";
    form.append(input);

    function visit(node: Readonly<HastNode>): DirectedNode {
      if (!node.children) return { node, text: node.value ?? "" };
      const children = node.children.map(visit);
      const tag = node.tagName ?? "";
      const header = tag === "p" && quoteAt(quotes, node) !== undefined;
      const text =
        header ||
        node.properties?.hidden === true ||
        tag === "pre" ||
        tag === CALLOUT_HEAD ||
        tag === FORMULA
          ? ""
          : children.map((child) => child.text).join("");
      let dir: string | undefined;
      if (tag === "blockquote" || tag === "li") {
        input.value = text;
        dir = new FormData(form).get("direction") === "rtl" ? "rtl" : "ltr";
      } else if (TEXT_BLOCK.test(tag) && text !== "") dir = "auto";
      const block = { ...node, children: children.map((child) => child.node) };
      if (dir === undefined) return { node: block, text };
      const properties = { ...node.properties, dir };
      return { node: { ...block, properties }, text };
    }
    return visit(tree).node;
  };
}
