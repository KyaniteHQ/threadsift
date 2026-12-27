import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Growth = ESTree.ArrayExpression | ESTree.ObjectExpression;

const isStoreWrite = ({ callee }: ESTree.CallExpression) =>
  callee.type === "MemberExpression" &&
  callee.property.type === "Identifier" &&
  callee.property.name === "setItem";

const spreads = (node: ESTree.Node | null) => node?.type === "SpreadElement";

const isGrowth = (node: Growth) =>
  node.type === "ArrayExpression"
    ? node.elements.some((element) => spreads(element)) &&
      node.elements.some((element) => element !== null && !spreads(element))
    : node.properties.some((property) => spreads(property)) &&
      node.properties.some((property) => property.type === "Property" && property.computed);

function boundNameOf(node: ESTree.Node | null): string | null {
  if (node === null) return null;

  if (node.type === "VariableDeclarator") {
    return node.id.type === "Identifier" ? node.id.name : null;
  }

  return node.type === "ArrayExpression" ||
    node.type === "ConditionalExpression" ||
    node.type === "ObjectExpression"
    ? boundNameOf(node.parent)
    : null;
}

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

    const collect = (node: Growth) => {
      if (isGrowth(node)) growths.push(node);
    };

    return {
      Program() {
        writes = false;
        growths = [];
      },
      ArrayExpression: collect,
      ObjectExpression: collect,
      CallExpression(node) {
        writes ||= isStoreWrite(node);
      },
      "Program:exit"() {
        if (!writes) return;

        const { text } = context.sourceCode;

        for (const node of growths) {
          const name = boundNameOf(node);
          const cut =
            name === null ? `${context.sourceCode.getText(node)}.slice(` : `${name}.slice(`;

          if (!text.includes(cut)) context.report({ node, messageId: "bound" });
        }
      },
    };
  },
});
