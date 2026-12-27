import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { constantOf, propertyOf, variableAt } from "../shared/constants.ts";

const ADDS = new Set(["add", "concat", "push", "set", "unshift"]);
const DROPS = new Set(["pop", "shift", "splice"]);

interface Growth {
  readonly node: ESTree.Node;
  readonly holder: ESTree.Node;
  readonly key: string;
}

const isStringify = (node: ESTree.Node) =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "JSON" &&
  propertyOf(node.callee) === "stringify";

const isStoreWrite = (context: Context, node: ESTree.CallExpression) =>
  propertyOf(node.callee) === "setItem" ||
  (node.callee.type === "Identifier" &&
    node.arguments.length > 1 &&
    node.arguments.some((argument) => isStringify(constantOf(context, argument))));

const isSpread = (node: ESTree.Node | null) => node?.type === "SpreadElement";

function addsEntry(node: ESTree.ArrayExpression | ESTree.ObjectExpression): boolean {
  return node.type === "ArrayExpression"
    ? node.elements.some((element) => isSpread(element)) && node.elements.length > 1
    : node.properties.some((property) => isSpread(property)) &&
        node.properties.some((property) => property.type === "Property" && property.computed);
}

const isRealCut = (node: ESTree.Node | null) =>
  node?.type === "CallExpression" &&
  propertyOf(node.callee) === "slice" &&
  node.arguments.length > 0 &&
  !(
    node.arguments.length === 1 &&
    node.arguments[0]?.type === "Literal" &&
    node.arguments[0].value === 0
  );

function outward(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  const { parent } = node;

  return parent === null ||
    parent.type.endsWith("Statement") ||
    parent.type === "VariableDeclarator"
    ? [node]
    : [node, ...outward(parent)];
}

function isCutLater(context: Context, { holder, key }: Growth): boolean {
  const owner = holder.type === "VariableDeclarator" ? holder.id : holder;
  const variable = owner.type === "Identifier" ? variableAt(context, owner, owner.name) : null;

  return (
    variable?.references.some(({ identifier }) => {
      const member = identifier.parent;
      const call = member?.parent ?? null;

      if (member?.type !== "MemberExpression" || member.object !== identifier) {
        return outward(identifier).some((node) => isRealCut(node));
      }

      const name = propertyOf(member);

      if (name === "length") {
        return call?.type === "AssignmentExpression" && call.left === member;
      }

      if (call?.type !== "CallExpression" || call.callee !== member) return false;

      if (name === "delete") {
        const [dropped] = call.arguments;

        return dropped !== undefined && context.sourceCode.getText(dropped) !== key;
      }

      return DROPS.has(name) || outward(call).some((node) => isRealCut(node));
    }) ?? false
  );
}

const holderOf = (node: ESTree.Node): ESTree.Node =>
  outward(node).at(-1)?.parent?.type === "VariableDeclarator"
    ? (outward(node).at(-1)?.parent ?? node)
    : node;

export const boundedStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a stored collection that grows by an entry per write and never drops one.",
    },
    messages: {
      bound:
        "This module saves to the browser's storage, and this adds an entry to what it saves without dropping an old one, so it grows until the storage is full. Keep a list in the order of use and cut it with .slice(-MAX) before it is saved.",
    },
  },
  createOnce(context) {
    let writes = false;
    let growths: Array<Growth> = [];

    const collect = (node: ESTree.ArrayExpression | ESTree.ObjectExpression) => {
      if (addsEntry(node)) growths.push({ node, holder: holderOf(node), key: "" });
    };

    return {
      Program() {
        writes = false;
        growths = [];
      },
      ArrayExpression: collect,
      ObjectExpression: collect,
      AssignmentExpression(node) {
        const { left } = node;

        if (left.type === "MemberExpression" && left.computed && left.property.type !== "Literal") {
          growths.push({ node, holder: left.object, key: "" });
        }
      },
      CallExpression(node) {
        writes ||= isStoreWrite(context, node);

        const { callee } = node;

        if (callee.type !== "MemberExpression" || !ADDS.has(propertyOf(callee))) return;

        const isCopy = propertyOf(callee) === "concat";
        const [first] = node.arguments;

        growths.push({
          node,
          holder: isCopy ? holderOf(node) : callee.object,
          key: first === undefined ? "" : context.sourceCode.getText(first),
        });
      },
      "Program:exit"() {
        if (!writes) return;

        for (const growth of growths) {
          if (
            !outward(growth.node).some((node) => isRealCut(node)) &&
            !isCutLater(context, growth)
          ) {
            context.report({ node: growth.node, messageId: "bound" });
          }
        }
      },
    };
  },
});
