import GithubSlugger from "github-slugger";

import { isGenerated } from "../../../src/core/contract/projection-markers.ts";
import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { treeNodes } from "../../../src/core/contract/tree-nodes.ts";
import { withoutTags } from "./post-headings.ts";
import { textOf } from "./ReaderLink.tsx";

const HEADING = /^h[1-6]$/u;

function fragmentOf(node: Readonly<HastNode>): string | null {
  const href = TEXT.parse(node.properties?.href);

  return node.tagName === "a" && href.startsWith("#") && !isGenerated(node) ? href.slice(1) : null;
}

function readable(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

function headingText(node: Readonly<HastNode>): string {
  if (node.tagName === "code") return textOf(node);

  return node.value === undefined
    ? (node.children ?? []).map((child) => headingText(child)).join("")
    : withoutTags(node.value);
}

function slugsOf(nodes: ReadonlyArray<HastNode>): ReadonlyMap<HastNode, string> {
  const slugger = new GithubSlugger();

  return new Map(
    nodes.flatMap((node) =>
      HEADING.test(node.tagName ?? "") && !isGenerated(node)
        ? [[node, slugger.slug(headingText(node))] as const]
        : [],
    ),
  );
}

export function rehypeHeadingLinks() {
  return (tree: Readonly<HastNode>): HastNode => {
    const nodes = treeNodes<HastNode>(tree);

    if (!nodes.some((node) => fragmentOf(node) !== null)) return tree;

    const slugs = slugsOf(nodes);
    const present = new Set(slugs.values());

    const slugOf = (node: Readonly<HastNode>): string | undefined => {
      const fragment = fragmentOf(node);

      if (fragment === null) return slugs.get(node);

      const exact = readable(fragment);

      return [exact, exact.toLowerCase()].find((slug) => present.has(slug));
    };

    const visit = (node: Readonly<HastNode>): HastNode => {
      const slug = slugOf(node);
      const children = node.children?.map((child) => visit(child));
      const properties = { ...node.properties, dataSlug: slug };

      return {
        ...node,
        ...(children === undefined ? null : { children }),
        ...(slug === undefined ? null : { properties }),
      };
    };

    return visit(tree);
  };
}
