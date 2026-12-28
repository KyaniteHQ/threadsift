import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { methodOf, sourceOf } from "../shared/const-source.ts";

const ROUTE = /\/api(?:\\?\/)[^\s"]/u;

const ROUTE_TEXT = /^\/api\/[^\s"]+$/u;

const ASKED = new Set(["startsWith", "endsWith", "includes"]);

const EQUAL = new Set(["===", "!==", "==", "!="]);

const LISTED_MIN = 2;

function textOf(node: ESTree.Node | null | undefined): string {
  if (node?.type === "Literal") return typeof node.value === "string" ? node.value : "";

  return node?.type === "TemplateLiteral"
    ? node.quasis.map(({ value }) => value.raw).join("1")
    : "";
}

function routesOf(list: ESTree.ArrayExpression | ESTree.ObjectExpression): number {
  const texts =
    list.type === "ArrayExpression"
      ? list.elements.map((element) =>
          element?.type === "ArrayExpression" ? textOf(element.elements[0]) : textOf(element),
        )
      : list.properties.map((property) =>
          property.type === "Property" ? textOf(property.key) : "",
        );

  return texts.filter((text) => ROUTE_TEXT.test(text)).length;
}

export const noRoutePatternRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a hand-written pattern or list that names API routes." },
    messages: {
      copy: "This is a second list of the routes and goes stale when a route is added, moved or removed. Ask the registered routes (app.routes, the access plan of the route) or read the constant of the path.",
    },
  },
  createOnce(context) {
    const report = (node: ESTree.Node): void => {
      context.report({ node, messageId: "copy" });
    };

    const judgeList = (node: ESTree.ArrayExpression | ESTree.ObjectExpression): void => {
      if (routesOf(node) >= LISTED_MIN) report(node);
    };

    const judgePattern = (node: ESTree.CallExpression | ESTree.NewExpression): void => {
      const [pattern] = node.arguments;

      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "RegExp" &&
        pattern !== undefined &&
        ROUTE.test(textOf(taggedText(sourceOf(context, pattern))))
      ) {
        report(node);
      }
    };

    return {
      Literal(node) {
        if ("regex" in node && ROUTE.test(node.regex.pattern)) report(node);
      },
      NewExpression: judgePattern,
      CallExpression(node) {
        judgePattern(node);

        const [asked] = node.arguments;

        if (ASKED.has(methodOf(node) ?? "") && ROUTE_TEXT.test(textOf(asked))) report(node);
      },
      BinaryExpression(node) {
        if (
          EQUAL.has(node.operator) &&
          [node.left, node.right].some((side) => ROUTE_TEXT.test(textOf(side)))
        ) {
          report(node);
        }
      },
      SwitchCase(node) {
        if (ROUTE_TEXT.test(textOf(node.test))) report(node);
      },
      ArrayExpression: judgeList,
      ObjectExpression: judgeList,
    };
  },
});

function taggedText(node: ESTree.Node): ESTree.Node {
  return node.type === "TaggedTemplateExpression" ? node.quasi : node;
}
