import { createElement, useMemo } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import type { Options } from "remark-rehype";
import { unified } from "unified";
import type { PluggableList } from "unified";

import { GFM_PLUGINS, HAST_HANDLERS } from "../../../src/core/contract/gfm-markdown.ts";
import { readerUrl } from "../../../src/core/contract/reader-url.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";

export interface PartProps {
  readonly node: HastNode;
  readonly children?: ReactNode;
  readonly id?: string | undefined;
  readonly dir?: string | undefined;
  readonly className?: string | undefined;
  readonly href?: string | undefined;
  readonly src?: string | undefined;
  readonly alt?: string | undefined;
  readonly title?: string | undefined;
  readonly checked?: boolean;
  readonly "aria-label"?: string | undefined;
  readonly "aria-describedby"?: string | undefined;
  readonly "data-highlights"?: string | undefined;
  readonly "data-callout"?: string | undefined;
  readonly "data-title"?: string | undefined;
  readonly "data-slug"?: string | undefined;
  readonly "data-tex"?: string | undefined;
  readonly "data-block"?: boolean | undefined;
}

export type MarkdownParts = Readonly<Record<string, ComponentType<PartProps>>>;

type Attribute = string | number | boolean | Readonly<{ textAlign: string }>;

type Drawn = WeakMap<HastNode, ReactElement>;

const ADDRESSES = new Set(["href", "src"]);
const TABLE_FRAMES = new Set(["table", "thead", "tbody", "tr"]);

function attributeOf(property: string): string {
  if (property.startsWith("aria")) return `aria-${property.slice(4).toLowerCase()}`;

  return property.startsWith("data")
    ? property.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)
    : property;
}

function attributesOf(node: Readonly<HastNode>): Readonly<Record<string, Attribute>> {
  const attributes: Record<string, Attribute> = {};

  for (const [property, value] of Object.entries(node.properties ?? {})) {
    const shown: unknown = Array.isArray(value) ? value.join(" ") : value;

    if (typeof shown === "string") {
      if (ADDRESSES.has(property)) attributes[property] = readerUrl(shown);
      else if (property === "align") attributes["style"] = { textAlign: shown };
      else attributes[attributeOf(property)] = shown;
    } else if (typeof shown === "number" || typeof shown === "boolean") {
      attributes[attributeOf(property)] = shown;
    }
  }

  return attributes;
}

function isDrawn(child: Readonly<HastNode>, parentTag: string): boolean {
  return !TABLE_FRAMES.has(parentTag) || child.value?.trim() !== "";
}

function childrenOf(node: Readonly<HastNode>, parts: MarkdownParts, drawn: Drawn): ReactNode {
  const counts = new Map<string, number>();
  const nodes: Array<ReactNode> = [];

  for (const child of node.children ?? []) {
    const { tagName } = child;

    if (tagName !== undefined) {
      const count = counts.get(tagName) ?? 0;
      counts.set(tagName, count + 1);
      nodes.push(elementOf(child, tagName, `${tagName}-${String(count)}`, parts, drawn));
    } else if (isDrawn(child, node.tagName ?? "")) nodes.push(child.value);
  }

  return nodes.length > 1 ? nodes : nodes[0];
}

function elementOf(
  node: HastNode,
  tagName: string,
  key: string,
  parts: MarkdownParts,
  drawn: Drawn,
): ReactElement {
  const before = drawn.get(node);

  if (before?.key === key) return before;

  const attributes = { ...attributesOf(node), key, children: childrenOf(node, parts, drawn) };
  const part = parts[tagName];
  const element =
    part === undefined
      ? createElement(tagName, attributes)
      : createElement(part, { ...attributes, node });

  drawn.set(node, element);

  return element;
}

const DRAWN = new WeakMap<MarkdownParts, Drawn>();

function drawnWith(parts: MarkdownParts): Drawn {
  const drawn = DRAWN.get(parts) ?? new WeakMap();

  DRAWN.set(parts, drawn);

  return drawn;
}

const AS_PARSED = (tree: HastNode): HastNode => tree;

export function MarkdownTree({
  text,
  parts,
  footnotes,
  rehypePlugins,
  marked = AS_PARSED,
}: Readonly<{
  text: string;
  parts: MarkdownParts;
  footnotes: Readonly<Options>;
  rehypePlugins: PluggableList;
  marked?: (tree: HastNode) => HastNode;
}>) {
  const parsed = useMemo((): HastNode => {
    const processor = unified()
      .use(remarkParse)
      .use(GFM_PLUGINS)
      .use(remarkRehype, { ...footnotes, allowDangerousHtml: true, handlers: HAST_HANDLERS })
      .use(rehypePlugins);

    return processor.runSync(processor.parse(text), text);
  }, [text, footnotes, rehypePlugins]);

  const tree = useMemo(() => marked(parsed), [marked, parsed]);

  return <>{childrenOf(tree, parts, drawnWith(parts))}</>;
}
