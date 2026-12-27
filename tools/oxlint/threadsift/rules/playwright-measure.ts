import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  functionAround,
  isFunction,
  isWithin,
  methodOf,
  outerFunction,
  siblingsOf,
  statementOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const GEOMETRY = new Set([
  "boundingBox",
  "getBoundingClientRect",
  "scrollTop",
  "scrollLeft",
  "scrollWidth",
  "scrollHeight",
  "offsetTop",
  "offsetLeft",
  "offsetWidth",
  "offsetHeight",
  "clientWidth",
  "clientHeight",
]);

const IMAGE = new Set(["currentSrc", "naturalWidth", "naturalHeight"]);

const FONTS_READY = /\bfonts\.ready\b/u;

const DECODED = /\.decode\(/u;

const RETRIES = new Set(["poll", "toPass"]);

const MAX_CALLERS = 3;

interface LayoutRead {
  readonly node: Node;
  readonly name: string;
}

interface Wait {
  readonly wanted: RegExp;
  readonly calls: ReadonlyArray<ESTree.CallExpression | ESTree.MemberExpression>;
}

function isRetried(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (RETRIES.has(methodOf(each) ?? "")) return true;

    return each.type === "CallExpression" && each.parent.type === "MemberExpression"
      ? RETRIES.has(methodOf(each.parent.parent) ?? "")
      : false;
  });
}

function waitedBefore(context: Context, node: Node, outer: Node, { wanted, calls }: Wait): boolean {
  const own = functionAround(node);

  return calls.some(
    (each) =>
      each.range[1] <= node.range[0] &&
      isWithin(each, outer) &&
      (own === null || !isWithin(node, each)) &&
      (each.type === "MemberExpression"
        ? wanted.test(context.sourceCode.getText(each))
        : nodeReaches(context, each, wanted)),
  );
}

function nameOf(outer: Node): Node | null {
  if (outer.type === "FunctionDeclaration") return outer.id;

  return outer.parent?.type === "VariableDeclarator" ? outer.parent.id : null;
}

function usesOf(context: Context, name: Node): Array<Node> {
  return (variableOf(context, name)?.references ?? []).flatMap(({ identifier }) =>
    identifier.parent?.type === "VariableDeclarator" ? [] : [identifier],
  );
}

function isReady(context: Context, node: Node, wait: Wait, depth = 0): boolean {
  if (isRetried(node)) return true;

  const outer = outerFunction(node);

  if (outer === null) return false;

  if (waitedBefore(context, node, outer, wait)) return true;

  if (depth === MAX_CALLERS) return false;

  return ancestorsOf(node).some((each) => {
    const name = isFunction(each) ? nameOf(each) : null;
    const uses = name === null ? [] : usesOf(context, name);

    return uses.length > 0 && uses.every((use) => isReady(context, use, wait, depth + 1));
  });
}

function boxesIn(node: Node, boxes: ReadonlyArray<Node>): boolean {
  return boxes.some((box) => isWithin(box, node));
}

export const playwrightMeasureRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a layout or image read of a browser test that runs before the fonts or the images are ready, and two boxes read one after the other.",
    },
    messages: {
      fonts:
        "A web font that loads after this read moves the layout, so the number depends on timing. Await document.fonts.ready in this function first, or read it inside expect.poll.",
      image:
        "The browser picks and loads an image after the page shows, so this read depends on timing. Await image.decode() first, or read it inside expect.poll.",
      split:
        "The page can move between two boundingBox() calls. Read both boxes in one evaluate and compare them there.",
    },
  },
  createOnce(context) {
    const reads: Array<LayoutRead> = [];
    const calls: Array<ESTree.CallExpression | ESTree.MemberExpression> = [];
    let inBrowserTest = false;

    return {
      before() {
        reads.length = 0;
        calls.length = 0;
        inBrowserTest = false;
      },
      ImportDeclaration(node) {
        if (/^(?:@playwright\/test|playwright(?:-core)?)$/u.test(node.source.value)) {
          inBrowserTest = true;
        }
      },
      CallExpression(node) {
        calls.push(node);
      },
      MemberExpression(node) {
        if (node.computed || node.property.type !== "Identifier") return;

        const { name } = node.property;

        if (name === "ready") calls.push(node);

        if (GEOMETRY.has(name) || IMAGE.has(name)) reads.push({ node, name });
      },
      ObjectPattern(node) {
        for (const property of node.properties) {
          if (
            property.type === "Property" &&
            property.key.type === "Identifier" &&
            IMAGE.has(property.key.name)
          ) {
            reads.push({ node: property, name: property.key.name });
          }
        }
      },
      "Program:exit"() {
        if (!inBrowserTest) return;

        const boxes = reads.flatMap(({ node, name }) => (name === "boundingBox" ? [node] : []));

        for (const { node, name } of reads) {
          const isImage = IMAGE.has(name);
          const wanted = isImage ? DECODED : FONTS_READY;

          if (!isReady(context, node, { wanted, calls })) {
            context.report({ node, messageId: isImage ? "image" : "fonts" });
          }
        }

        for (const box of boxes) {
          const { list, at } = siblingsOf(statementOf(box));
          const before = list[at - 1];

          if (before !== undefined && boxesIn(before, boxes)) {
            context.report({ node: box, messageId: "split" });
          }
        }
      },
    };
  },
});
