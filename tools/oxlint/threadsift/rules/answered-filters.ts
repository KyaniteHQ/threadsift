import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  calledName,
  functionAround,
  isBefore,
  leaves,
  memberName,
  nodesIn,
  textOf,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const CONTROL =
  /^(?:filters?|needle|query|search|sort|term|typed|words)$|(?:Filters?|Query|Search|Sort|Term)$/u;

const COMPARES = /^(?:is|same|equals|matches|readFor|continues)/u;

type Region = Readonly<{ state: string; holds: (node: Node) => boolean }>;

function tagTest(context: Context, test: Node): Readonly<{ state: string; ready: boolean }> | null {
  if (test.type !== "BinaryExpression" || !/^[!=]==$/u.test(test.operator)) return null;

  const { left, right } = test;

  return left.type === "MemberExpression" &&
    /^(?:kind|status)$/u.test(memberName(left) ?? "") &&
    right.type === "Literal" &&
    right.value === "ready"
    ? { state: textOf(context, left.object), ready: test.operator === "===" }
    : null;
}

function readyTest(context: Context, test: Node): ReturnType<typeof tagTest> {
  if (test.type !== "LogicalExpression") return tagTest(context, test);

  const wanted = test.operator === "&&";

  return (
    [test.left, test.right]
      .map((side) => readyTest(context, side))
      .find((tag) => tag?.ready === wanted) ?? null
  );
}

function within(outer: Node | null): Region["holds"] {
  return (node) =>
    outer !== null && outer.range[0] <= node.range[0] && node.range[1] <= outer.range[1];
}

function regionOf(context: Context, node: Node): Region | null {
  if (node.type === "SwitchCase") {
    const { parent, test } = node;

    return parent.type === "SwitchStatement" &&
      parent.discriminant.type === "MemberExpression" &&
      test?.type === "Literal" &&
      test.value === "ready"
      ? { state: textOf(context, parent.discriminant.object), holds: within(node) }
      : null;
  }

  if (node.type === "LogicalExpression" && node.operator === "&&") {
    const tag = readyTest(context, node.left);

    return tag?.ready === true ? { state: tag.state, holds: within(node.right) } : null;
  }

  if (node.type !== "IfStatement" && node.type !== "ConditionalExpression") return null;

  const tag = readyTest(context, node.test);

  if (tag === null) return null;

  if (tag.ready) return { state: tag.state, holds: within(node.consequent) };

  if (node.type === "ConditionalExpression" || !leaves(node.consequent)) {
    return { state: tag.state, holds: within(node.alternate) };
  }

  const owner = functionAround(node);

  return {
    state: tag.state,
    holds: (each) => isBefore(node, each) && functionAround(each) === owner,
  };
}

function comesFrom(context: Context, node: Node, state: string): boolean {
  if (textOf(context, node) === state) return true;

  if (node.type === "MemberExpression") return comesFrom(context, node.object, state);

  if (node.type !== "Identifier") return false;

  const source = valueOf(context, node);

  if (source !== node) return comesFrom(context, source, state);

  const declared = definitionOf(context, node)?.node;

  return (
    declared?.type === "VariableDeclarator" &&
    declared.id.type === "ObjectPattern" &&
    declared.init !== null &&
    comesFrom(context, declared.init, state)
  );
}

function isControl(node: Node): boolean {
  if (node.type === "Identifier") return CONTROL.test(node.name);

  return (
    node.type === "MemberExpression" &&
    (CONTROL.test(memberName(node) ?? "") || isControl(node.object))
  );
}

function parts(node: Node): ReadonlyArray<Node> {
  return node.type === "ObjectExpression"
    ? node.properties.flatMap((property) =>
        property.type === "Property" ? parts(property.value) : [property.argument],
      )
    : [node];
}

function joined(node: Node): ReadonlyArray<Node> {
  if (node.type === "CallExpression") {
    return COMPARES.test(calledName(node) ?? "") ? [] : node.arguments.flatMap(parts);
  }

  if (node.type === "TemplateLiteral") return node.expressions;

  if (node.type !== "JSXOpeningElement") return [];

  return node.attributes.flatMap((attribute) =>
    attribute.type === "JSXAttribute" && attribute.value?.type === "JSXExpressionContainer"
      ? [attribute.value.expression]
      : [],
  );
}

function liveBeside(context: Context, node: Node, state: string): Node | null {
  const described = joined(node);
  const answered = described.filter((part) => comesFrom(context, part, state));

  return answered.length === 0
    ? null
    : (described.find((part) => isControl(part) && !comesFrom(context, part, state)) ?? null);
}

export const answeredFiltersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to describe an answer with the filters of the screen: while the next answer is on its way, the words name filters that the rows on screen were not read for.",
    },
    messages: {
      live: "This joins the answer on screen with the filters as they are typed now, and the next answer is not here yet. Keep the filters of the request in the ready state and read them from there, such as list.filters.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        if (!context.sourceCode.text.includes("ready")) return;

        const nodes = [...nodesIn(program)];
        const regions = nodes.flatMap((node) => regionOf(context, node) ?? []);
        const describing = nodes.filter((node) => joined(node).some((part) => isControl(part)));
        const found = new Set<Node>();

        for (const { state, holds } of regions) {
          for (const node of describing) {
            const live = holds(node) ? liveBeside(context, node, state) : null;

            if (live !== null) found.add(live);
          }
        }

        for (const node of found) context.report({ node, messageId: "live" });
      },
    };
  },
});
