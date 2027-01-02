import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import type { CALLOUT_NAMES } from "./reader-text.ts";
import { textOf } from "./ReaderLink.tsx";

export type CalloutKind = keyof typeof CALLOUT_NAMES;

export type CalloutTitle = "none" | "kind" | "own";

export const CALLOUT_HEAD = "callout-head";

const MARKER = /^\[!([\w-]+)\][+-]?[ \t]*/u;

const CLASS_PART = /^(?:type)?-(?=[a-z])/iu;

const LINE_END = /\r\n|\r|\n/u;

const GITHUB_KINDS: ReadonlySet<string> = new Set<CalloutKind>([
  "note",
  "tip",
  "important",
  "warning",
  "caution",
]);

const SAVED_KINDS: ReadonlyMap<string, CalloutKind> = new Map([
  ["note", "note"],
  ["tip", "tip"],
  ["hint", "tip"],
  ["success", "tip"],
  ["important", "important"],
  ["warning", "warning"],
  ["attention", "warning"],
  ["caution", "caution"],
  ["danger", "caution"],
  ["error", "caution"],
  ["failure", "caution"],
  ["bug", "caution"],
]);

interface FirstLine {
  readonly line: ReadonlyArray<HastNode>;
  readonly end: ReadonlyArray<HastNode>;
  readonly rest: ReadonlyArray<HastNode>;
}

const text = (value: string): ReadonlyArray<HastNode> =>
  value === "" ? [] : [{ type: "text", value }];

function firstLineOf(children: ReadonlyArray<HastNode>): FirstLine {
  const at = children.findIndex(
    ({ tagName, value }) => tagName === "br" || LINE_END.test(value ?? ""),
  );
  const last = children[at];

  if (last === undefined) return { line: children, end: [], rest: [] };

  const line = children.slice(0, at);
  const rest = children.slice(at + 1);

  if (last.tagName === "br") return { line, end: [last], rest };

  const value = last.value ?? "";
  const [ending = ""] = LINE_END.exec(value) ?? [];
  const cut = value.indexOf(ending);

  return {
    line: [...line, ...text(value.slice(0, cut))],
    end: text(ending),
    rest: [...text(value.slice(cut + ending.length)), ...rest],
  };
}

function span(
  properties: NonNullable<HastNode["properties"]>,
  children: ReadonlyArray<HastNode>,
): HastNode {
  return { type: "element", tagName: "span", properties, children };
}

export function hidden(children: ReadonlyArray<HastNode>): ReadonlyArray<HastNode> {
  return children.length === 0 ? [] : [span({ hidden: true, dir: "ltr" }, children)];
}

function titled(children: ReadonlyArray<HastNode>): ReadonlyArray<HastNode> {
  return children.length === 0 ? [] : [span({ className: "callout-title", dir: "auto" }, children)];
}

function named(title: string): ReadonlyArray<HastNode> {
  const [part = ""] = CLASS_PART.exec(title) ?? [];
  const properties = { className: "callout-title callout-name", dir: "ltr", lang: APP_LANGUAGE };

  return [...hidden(text(part)), span(properties, text(title.slice(part.length)))];
}

function headed(quote: Readonly<HastNode>): HastNode | null {
  const blocks = quote.children ?? [];
  const paragraph = blocks.find(({ type }) => type === "element");
  const { line, end, rest } = firstLineOf(paragraph?.children ?? []);
  const [first, ...others] = line;
  const [marker, written = ""] = MARKER.exec(first?.value ?? "") ?? [];

  if (paragraph?.tagName !== "p" || first === undefined || marker === undefined) return null;

  const title = [...text((first.value ?? "").slice(marker.length)), ...others];
  const shown = title.map((node) => textOf(node)).join("");
  const words = shown.trim().toLowerCase();
  const name = written.toLowerCase().replace(CLASS_PART, "");
  const isClassPart = name !== written.toLowerCase() && words === written.toLowerCase();
  const kind = SAVED_KINDS.get(name);

  if (title.length === 0 && !GITHUB_KINDS.has(name)) return null;

  const origin: CalloutTitle =
    title.length === 0 ? "none" : isClassPart || words === name ? "kind" : "own";
  const properties = { dataCallout: kind, dataTitle: origin };
  const head: HastNode = {
    type: "element",
    tagName: CALLOUT_HEAD,
    properties,
    children: [
      ...hidden(text(marker)),
      ...(isClassPart ? named(shown) : titled(title)),
      ...hidden(end),
    ],
  };
  const alone = rest.length === 0 ? { className: "callout-alone" } : {};
  const opening = {
    ...paragraph,
    properties: { ...paragraph.properties, ...alone },
    children: [head, ...rest],
  };
  const box = { ...quote.properties, dataCallout: kind ?? "note" };

  return {
    ...quote,
    properties: box,
    children: blocks.map((block) => (block === paragraph ? opening : block)),
  };
}

export function rehypeCallouts() {
  const visit = (node: Readonly<HastNode>): HastNode => {
    if (node.children === undefined) return node;

    const drawn = { ...node, children: node.children.map((child) => visit(child)) };

    return (node.tagName === "blockquote" ? headed(drawn) : null) ?? drawn;
  };

  return visit;
}
