import { codePointCount } from "../../../src/core/contract/code-points.ts";
import { raisedInPlainText } from "../../../src/core/contract/drawn-tags.ts";
import {
  FAILED_PICTURE,
  FOOTNOTE_BACKREF,
  FOOTNOTE_BACKREF_PROPERTY,
  FOOTNOTE_LABEL,
  FOOTNOTE_LABEL_ID,
  FOOTNOTE_REF,
  FOOTNOTE_REF_PROPERTY,
} from "../../../src/core/contract/projection-markers.ts";
import { projectTree } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { treeNodes } from "../../../src/core/contract/tree-nodes.ts";
import { COPIED } from "./highlight-target.ts";

interface DomProjection {
  readonly text: string;
  readonly spanOf: (range: Range) => { readonly start: number; readonly end: number } | null;
}

const CODE_END: HastNode = { type: "text", value: "\n" };

function marker(node: HTMLElement, name: string): string | undefined {
  return node.getAttribute(name) ?? undefined;
}

function elementOf(node: HTMLElement, children: ReadonlyArray<HastNode>): HastNode {
  const label = node.hasAttribute(FOOTNOTE_LABEL);
  const failedPicture = marker(node, FAILED_PICTURE);
  const picture = failedPicture !== undefined;

  return {
    type: "element",
    tagName: picture ? "img" : label ? "h2" : node.localName,
    properties: {
      id: label ? FOOTNOTE_LABEL_ID : node.id,
      [FOOTNOTE_REF_PROPERTY]: marker(node, FOOTNOTE_REF),
      [FOOTNOTE_BACKREF_PROPERTY]: marker(node, FOOTNOTE_BACKREF),
      alt: node.getAttribute("alt") ?? undefined,
      src: failedPicture ?? node.getAttribute("src") ?? undefined,
    },
    children: picture ? [] : children,
  };
}

function isAdded(node: HTMLElement): boolean {
  return node.localName === "button" || Object.hasOwn(node.dataset, "projectionIgnore");
}

function lettersIn(nodes: ReadonlyArray<HastNode>): number {
  return treeNodes<HastNode>({ type: "root", children: nodes }).reduce(
    (letters, { value = "" }) => letters + value.length,
    0,
  );
}

export function leftOutOfCopy(node: HTMLElement): boolean {
  const isShown = node.getAttribute("hidden") !== "" && !isAdded(node);

  return !isShown && !node.matches(COPIED);
}

function copiedPart(node: Node, range: Range): HastNode | null {
  if (!range.intersectsNode(node)) return null;

  if (node instanceof Text) {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;

    return { type: "text", value: node.data.slice(from, to) };
  }

  if (!(node instanceof HTMLElement) || leftOutOfCopy(node)) return null;

  const children = Array.from(node.childNodes).flatMap((child) => copiedPart(child, range) ?? []);

  if (node.localName === "sup" || node.localName === "sub") {
    const { text } = projectTree({ type: "root", children });

    return { type: "text", value: raisedInPlainText(node.localName, text) };
  }

  const { exact } = node.dataset;

  return exact !== undefined && lettersIn(children) === node.textContent.length
    ? { type: "text", value: exact }
    : elementOf(node, children);
}

export function holdsDrawn(root: Element, range: Range): boolean {
  return Array.from(root.querySelectorAll(`sup, sub, [data-exact], ${COPIED}:not([hidden])`)).some(
    (part) => range.intersectsNode(part),
  );
}

export function holdsWhole(range: Range, formula: HTMLElement): boolean {
  return copiedPart(formula, range)?.value === formula.dataset["exact"];
}

export function copiedText(root: Element, range: Range): string {
  return projectTree(copiedPart(root, range) ?? { type: "root" }).text.trim();
}

function adaptor() {
  const texts = new Map<HastNode, Text>();

  const adapt = (node: Node): HastNode | null => {
    if (node instanceof Text) {
      const text: HastNode = { type: "text", value: node.data };
      texts.set(text, node);

      return text;
    }

    if (!(node instanceof HTMLElement) || isAdded(node)) return null;

    const children = Array.from(node.childNodes).flatMap((child) => {
      const adapted = adapt(child);

      return adapted === null ? [] : [adapted];
    });

    return elementOf(node, node.localName === "pre" ? [...children, CODE_END] : children);
  };

  return { adapt, texts };
}

export function projectDom(root: Element): DomProjection {
  const { adapt, texts } = adaptor();
  const { text, pieces } = projectTree(adapt(root) ?? { type: "root" });

  return {
    text,
    spanOf: (range) => {
      let start = Infinity;
      let end = -Infinity;

      for (const piece of pieces) {
        const dom = texts.get(piece.node);

        if (dom === undefined || !range.intersectsNode(dom)) continue;

        const from = Math.max(piece.from, dom === range.startContainer ? range.startOffset : 0);
        const to = Math.min(piece.to, dom === range.endContainer ? range.endOffset : dom.length);

        if (from < to) {
          start = Math.min(start, piece.at + codePointCount(dom.data.slice(piece.from, from)));
          end = Math.max(end, piece.at + codePointCount(dom.data.slice(piece.from, to)));
        }
      }

      return start === Infinity ? null : { start, end };
    },
  };
}
