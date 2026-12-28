import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { countIn, pluralAfter } from "../shared/counts.ts";
import {
  attributeOf,
  branchesOf,
  expressionOf,
  isBlank,
  isFunction,
  isIntrinsic,
  tagOf,
} from "../shared/jsx.ts";
import { usesOf, valueOf } from "../shared/values.ts";

const LIVE_ROLES = new Set(["alert", "status", "log"]);
const MAX_DEPTH = 4;

function mayBeLiveRole(context: Context, node: ESTree.Node): boolean {
  const role = valueOf(context, node);

  if (role.type === "ConditionalExpression" || role.type === "LogicalExpression") {
    return branchesOf(role).some((branch) => mayBeLiveRole(context, branch));
  }

  return role.type === "Literal" && LIVE_ROLES.has(String(role.value));
}

function isLive(context: Context, element: ESTree.JSXElement): boolean {
  const role = expressionOf(attributeOf(element, "role"));

  return (
    tagOf(element) === "output" ||
    attributeOf(element, "aria-live") !== null ||
    (role !== null && mayBeLiveRole(context, role))
  );
}

function saysLiterally(element: ESTree.JSXElement, name: string, value: string): boolean {
  const expression = expressionOf(attributeOf(element, name));

  return expression?.type === "Literal" && expression.value === value;
}

function alwaysInterrupts(node: ESTree.Node): boolean {
  let at: ESTree.Node | null = node;

  while (at !== null) {
    if (
      at.type === "JSXElement" &&
      (saysLiterally(at, "role", "alert") || saysLiterally(at, "aria-live", "assertive"))
    ) {
      return true;
    }

    at = at.parent;
  }

  return false;
}

function returnsEarlier(from: ESTree.Node, body: ESTree.Node): boolean {
  return (
    body.type === "BlockStatement" &&
    body.body.some(
      (statement) =>
        statement.type === "IfStatement" &&
        statement.range[1] < from.range[0] &&
        (statement.consequent.type === "ReturnStatement" ||
          (statement.consequent.type === "BlockStatement" &&
            statement.consequent.body.at(-1)?.type === "ReturnStatement")),
    )
  );
}

function holdsInBoth(
  context: Context,
  { consequent, alternate }: ESTree.ConditionalExpression,
  element: ESTree.Node,
): boolean {
  if (element.type !== "Identifier") return false;

  const held = new RegExp(String.raw`\b${element.name}\b`, "u");

  return [consequent, alternate].every((side) => held.test(context.sourceCode.getText(side)));
}

function comesAndGoes(context: Context, element: ESTree.Node, depth = 0): boolean {
  let child = element;
  let { parent } = element;

  while (parent !== null) {
    if (isFunction(parent)) return parent.body !== null && returnsEarlier(element, parent.body);

    if (parent.type === "ConditionalExpression" && parent.test !== child) {
      return !holdsInBoth(context, parent, element);
    }

    if (parent.type === "LogicalExpression" && parent.right === child) return true;

    if (parent.type === "IfStatement" || parent.type === "SwitchCase") return true;

    if (parent.type === "VariableDeclarator" && parent.id.type === "Identifier") {
      return (
        depth < MAX_DEPTH &&
        usesOf(context, parent.id).some((use) => comesAndGoes(context, use, depth + 1))
      );
    }

    child = parent;
    ({ parent } = parent);
  }

  return false;
}

function isFixedText(context: Context, expression: ESTree.Expression): boolean {
  if (expression.type === "Literal") return typeof expression.value === "string";

  if (expression.type === "MemberExpression") {
    return !expression.computed && isFixedText(context, expression.object);
  }

  if (expression.type !== "Identifier") return false;

  const definition = definitionOf(context, expression);

  return (
    definition?.type === "ImportBinding" ||
    (definition?.type === "Variable" &&
      definition.parent?.type === "VariableDeclaration" &&
      definition.parent.kind === "const" &&
      definition.parent.parent.type === "Program")
  );
}

function holdsFixedText(context: Context, children: ReadonlyArray<ESTree.JSXChild>): boolean {
  const filled = children.filter((child) => !isBlank(child));

  return (
    filled.length > 0 &&
    filled.every((child) => {
      if (child.type === "JSXText") return true;

      if (child.type === "JSXExpressionContainer") {
        return (
          child.expression.type !== "JSXEmptyExpression" && isFixedText(context, child.expression)
        );
      }

      return (
        child.type === "JSXElement" &&
        isIntrinsic(child) &&
        !isLive(context, child) &&
        holdsFixedText(context, child.children)
      );
    })
  );
}

function saysCount(context: Context, node: ESTree.Node): boolean {
  const at = valueOf(context, node);

  if (at.type === "ConditionalExpression" || at.type === "LogicalExpression") {
    return branchesOf(at).some((branch) => saysCount(context, branch));
  }

  if (at.type === "TemplateLiteral") {
    return at.expressions.some((expression) => countIn(context, expression) !== null);
  }

  return (
    at.type === "CallExpression" &&
    at.arguments.some((argument) => countIn(context, argument) !== null)
  );
}

function holdsDerivedText(context: Context, children: ReadonlyArray<ESTree.JSXChild>): boolean {
  return children.some((child, index) => {
    if (child.type === "JSXElement") {
      return (
        isIntrinsic(child) && !isLive(context, child) && holdsDerivedText(context, child.children)
      );
    }

    if (child.type !== "JSXExpressionContainer") return false;

    const next = children[index + 1];
    const counts =
      next?.type === "JSXText" &&
      (pluralAfter(next.value) !== null || /^\s*(?:of|\/)\s*$/u.test(next.value)) &&
      countIn(context, child.expression) !== null;

    return counts || saysCount(context, child.expression);
  });
}

export const liveRegionRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A live region stays mounted while its text changes, because a screen reader speaks only a change inside a region it already knows.",
    },
    messages: {
      mounted:
        "This live region is mounted together with its text, so a screen reader may never speak it. Render the region always and make only its children conditional, as AssertiveNote and AlertRegion do. When the text is there from the start, use a plain element.",
      fixed:
        "This live region holds a fixed text, so no change in it is ever spoken, or a note nobody asked for is. Use a plain element, or fill the region when the state changes.",
      described:
        "An element that always interrupts the screen reader, or sits in a region that does, carries no id, referenced or not. A reference often comes from another component, and a described field then speaks the text a second time. Drop role alert or the id, or make the role conditional, as Alert does.",
      derived:
        "This live region holds a count that is worked out again on every render, so a screen reader speaks every step in between. Render the text in a plain element and speak it through SettledAnnouncement, which waits until it settles.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        const id = attributeOf(node, "id");

        if (id !== null && alwaysInterrupts(node)) {
          context.report({ node: id, messageId: "described" });
        }

        if (!isLive(context, node)) return;

        if (comesAndGoes(context, node)) {
          context.report({ node: node.openingElement, messageId: "mounted" });
        } else if (holdsFixedText(context, node.children)) {
          context.report({ node: node.openingElement, messageId: "fixed" });
        } else if (holdsDerivedText(context, node.children)) {
          context.report({ node: node.openingElement, messageId: "derived" });
        }
      },
    };
  },
});
