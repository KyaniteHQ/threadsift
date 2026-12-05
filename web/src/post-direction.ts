import type { HastNode } from "../../src/core/contract/text-projection.ts";
import type { XAttribution } from "../../src/core/contract/x-attribution.ts";

const TEXT_BLOCK = /^(?:p|td|th|h[1-6])$/u;

interface DirectedNode {
  readonly node: HastNode;
  readonly text: string;
}

export function rehypeDirection(profiles?: XAttribution | null) {
  const headers = new Set(
    Object.values(profiles ?? {}).flatMap(
      (profile) => profile.quotes?.map(({ line }) => line) ?? [],
    ),
  );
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
      const header = tag === "p" && headers.has(node.position?.start.line ?? 0);
      const text = header || tag === "pre" ? "" : children.map((child) => child.text).join("");
      let dir: string | undefined;
      if (tag === "blockquote" || tag === "li") {
        input.value = text;
        dir = new FormData(form).get("direction") === "rtl" ? "rtl" : "ltr";
      } else if (TEXT_BLOCK.test(tag)) dir = "auto";
      const block = { ...node, children: children.map((child) => child.node) };
      if (dir === undefined) return { node: block, text };
      const properties = { ...node.properties, dir };
      return { node: { ...block, properties }, text };
    }
    return visit(tree).node;
  };
}
