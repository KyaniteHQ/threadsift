import { createElement } from "react";
import type { ComponentType, ReactNode } from "react";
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
}

export type MarkdownParts = Readonly<Record<string, ComponentType<PartProps>>>;

type Attribute = string | number | boolean | Readonly<{ textAlign: string }>;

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

type TagClasses = Readonly<Partial<Record<string, string>>>;

interface Drawing {
  readonly parts: MarkdownParts;
  readonly classes: TagClasses;
}

function classOf(own: string | undefined, given: Attribute | undefined): string | undefined {
  if (typeof given !== "string") return own;

  return own === undefined ? given : `${own} ${given}`;
}

function childrenOf(node: Readonly<HastNode>, drawing: Drawing): ReactNode {
  const counts = new Map<string, number>();
  const drawn: Array<ReactNode> = [];

  for (const child of node.children ?? []) {
    const { tagName } = child;

    if (tagName !== undefined) {
      const count = counts.get(tagName) ?? 0;
      counts.set(tagName, count + 1);
      drawn.push(elementOf(child, tagName, `${tagName}-${String(count)}`, drawing));
    } else if (isDrawn(child, node.tagName ?? "")) drawn.push(child.value);
  }

  return drawn.length > 1 ? drawn : drawn[0];
}

function elementOf(
  node: Readonly<HastNode>,
  tagName: string,
  key: string,
  drawing: Drawing,
): ReactNode {
  const given = attributesOf(node);
  const className = classOf(drawing.classes[tagName], given["className"]);
  const attributes = { ...given, className, key, children: childrenOf(node, drawing) };
  const part = drawing.parts[tagName];

  return part === undefined
    ? createElement(tagName, attributes)
    : createElement(part, { ...attributes, node });
}

export function MarkdownTree({
  text,
  parts,
  classes,
  footnotes,
  rehypePlugins,
}: Readonly<{
  text: string;
  parts: MarkdownParts;
  classes: TagClasses;
  footnotes: Readonly<Options>;
  rehypePlugins: PluggableList;
}>) {
  const processor = unified()
    .use(remarkParse)
    .use(GFM_PLUGINS)
    .use(remarkRehype, { ...footnotes, allowDangerousHtml: true, handlers: HAST_HANDLERS })
    .use(rehypePlugins);

  const tree: HastNode = processor.runSync(processor.parse(text));

  return <>{childrenOf(tree, { parts, classes })}</>;
}
