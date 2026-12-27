import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { attributeOf, branchesOf, expressionOf, isFunction } from "../shared/jsx.ts";

const REFERENCES = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-labelledby",
  "htmlFor",
]);
const DESCRIBING = /describ/iu;

interface Reference {
  readonly attribute: ESTree.JSXAttribute;
  readonly element: ESTree.JSXElement;
  readonly described: boolean;
}

interface Found {
  readonly targets: Map<string, Array<ESTree.JSXElement>>;
  readonly references: Map<string, Array<Reference>>;
}

function pathOf(node: ESTree.Node): Array<ESTree.Node> {
  const path: Array<ESTree.Node> = [];
  let at: ESTree.Node | null = node;

  while (at !== null) {
    path.push(at);
    at = at.parent;
  }

  return path;
}

function ownerOf(node: ESTree.Node): ESTree.Node | null {
  return pathOf(node).findLast((each) => isFunction(each)) ?? null;
}

function isBranch(node: ESTree.Node): boolean {
  const { parent } = node;

  return (
    (parent?.type === "ConditionalExpression" && parent.test !== node) ||
    (parent?.type === "LogicalExpression" && parent.right === node)
  );
}

function mayBeAbsentFrom(target: ESTree.JSXElement, element: ESTree.JSXElement): boolean {
  const around = new Set(pathOf(element));

  return pathOf(target).some((node) => !around.has(node) && isBranch(node));
}

function saysLive(element: ESTree.JSXElement): boolean {
  const role = expressionOf(attributeOf(element, "role"));

  return (
    attributeOf(element, "aria-live") !== null ||
    (role !== null &&
      branchesOf(role).some((branch) => branch.type === "Literal" && branch.value === "alert"))
  );
}

function namesIn(context: Context, expression: ESTree.Expression): Array<string> {
  const direct = context.sourceCode.getText(expression);

  if (expression.type === "Identifier" || expression.type === "TemplateLiteral") return [direct];

  return [...new Set(direct.match(/\b[A-Za-z_$][\w$]*\b/gu))];
}

function added<Value>(map: Map<string, Array<Value>>, key: string, value: Value): void {
  const held = map.get(key);

  if (held === undefined) map.set(key, [value]);
  else held.push(value);
}

export const idReferenceRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "An id reference names an element that is on the page, and an element that describes a control is not a live region too.",
    },
    messages: {
      absent:
        "The element with this id is rendered only in some states, so the reference points at nothing in the others. Set the reference under the same condition, as in {{attribute}}={open ? id : undefined}.",
      twice:
        "This element describes a control through its id and is a live region too, so a screen reader speaks its text twice. Take the live role off, or announce it only where no control is described by it.",
    },
  },
  createOnce(context) {
    let found: Found = { targets: new Map(), references: new Map() };

    return {
      before() {
        found = { targets: new Map(), references: new Map() };
      },
      JSXElement(node) {
        for (const attribute of node.openingElement.attributes) {
          if (attribute.type !== "JSXAttribute") continue;

          const name = attribute.name.type === "JSXIdentifier" ? attribute.name.name : "";
          const expression = expressionOf(attribute);

          if (expression === null) continue;

          if (name === "id") {
            added(found.targets, context.sourceCode.getText(expression), node);
          } else if (REFERENCES.has(name) || DESCRIBING.test(name)) {
            for (const key of namesIn(context, expression)) {
              added(found.references, key, {
                attribute,
                element: node,
                described: DESCRIBING.test(name),
              });
            }
          }
        }
      },
      "Program:exit"() {
        for (const [key, targets] of found.targets) {
          const references = found.references.get(key) ?? [];

          for (const { attribute, element } of references) {
            const near = targets.filter((target) => ownerOf(target) === ownerOf(element));
            const name = attribute.name.type === "JSXIdentifier" ? attribute.name.name : "";
            const expression = expressionOf(attribute);

            if (
              REFERENCES.has(name) &&
              (expression?.type === "Identifier" || expression?.type === "TemplateLiteral") &&
              near.length > 0 &&
              near.every((target) => mayBeAbsentFrom(target, element))
            ) {
              context.report({ node: attribute, messageId: "absent", data: { attribute: name } });
            }
          }

          if (references.some(({ described }) => described)) {
            for (const target of targets.filter((each) => saysLive(each))) {
              context.report({ node: target.openingElement, messageId: "twice" });
            }
          }
        }
      },
    };
  },
});
