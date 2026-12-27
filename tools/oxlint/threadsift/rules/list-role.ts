import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const LISTS = new Set(["menu", "ol", "ul"]);

const nameOf = (element: ESTree.JSXOpeningElement) =>
  element.name.type === "JSXIdentifier" ? element.name.name : "";

const valueOf = (element: ESTree.JSXOpeningElement, name: string) => {
  const attribute = element.attributes.find(
    (each) =>
      each.type === "JSXAttribute" && each.name.type === "JSXIdentifier" && each.name.name === name,
  );

  return attribute?.type === "JSXAttribute" && attribute.value?.type === "Literal"
    ? attribute.value.value
    : null;
};

function isHidden(node: ESTree.Node | null): boolean {
  if (node === null) return false;

  return (
    (node.type === "JSXElement" && valueOf(node.openingElement, "aria-hidden") === "true") ||
    isHidden(node.parent)
  );
}

export const listRoleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        'Ask for role="list" on every list, because Safari takes the list away from a screen reader once CSS removes its markers.',
    },
    messages: {
      role: 'Add role="list" to this <{{name}}>. The app\'s CSS removes list markers, and Safari then stops telling a screen reader that this is a list and how long it is.',
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        const name = nameOf(node);

        if (LISTS.has(name) && valueOf(node, "role") === null && !isHidden(node.parent)) {
          context.report({ node, messageId: "role", data: { name } });
        }
      },
    };
  },
});
