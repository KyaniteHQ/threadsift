import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import type { Name } from "../shared/bindings.ts";
import { methodOf, nameOfKey, sourceOf, withoutTypes } from "../shared/const-source.ts";

const PAGE_ARGUMENTS = 3;

const ONLY_TESTED = new Set([
  "BinaryExpression",
  "LogicalExpression",
  "UnaryExpression",
  "IfStatement",
  "WhileStatement",
  "ConditionalExpression",
  "ExpressionStatement",
]);

const SMALLER = new Set(["<", "<="]);

const LARGER = new Set([">", ">="]);

const EXITS = new Set(["ReturnStatement", "BreakStatement", "ThrowStatement"]);

const CURSORS = new Set(["cursor", "truncated"]);

function isListCall(context: Context, node: ESTree.Node | null): boolean {
  if (node === null) return false;

  const read = withoutTypes(node);
  const call = read.type === "AwaitExpression" ? withoutTypes(read.argument) : read;

  if (call.type !== "CallExpression" || methodOf(call) !== "list") return false;

  const [first] = call.arguments;

  return (
    call.arguments.length === PAGE_ARGUMENTS ||
    (first !== undefined && sourceOf(context, first).type === "ObjectExpression")
  );
}

function variableOf(context: Context, name: Name): Variable | null {
  const scope = context.sourceCode.getScope(name);

  for (const inner of scope.childScopes) {
    const variable = inner.set.get(name.name);

    if (variable?.identifiers.some((identifier) => identifier === name) === true) return variable;
  }

  for (let at: typeof scope | null = scope; at !== null; at = at.upper) {
    const variable = at.set.get(name.name);

    if (variable !== undefined) return variable;
  }

  return null;
}

function takesCursor(context: Context, target: ESTree.Node | undefined): boolean {
  if (target?.type === "ObjectPattern") {
    return target.properties.some(
      (property) => property.type === "RestElement" || CURSORS.has(nameOfKey(property.key) ?? ""),
    );
  }

  if (target?.type !== "Identifier") return true;

  const variable = variableOf(context, target);

  return (
    variable === null ||
    variable.references.some(({ identifier }) => passesCursor(context, identifier))
  );
}

function passesCursor(context: Context, page: ESTree.Node): boolean {
  const parent = page.parent ?? null;

  if (parent === null) return false;
  if (parent.type === "VariableDeclarator") {
    return parent.id !== page && takesCursor(context, parent.id);
  }
  if (parent.type === "AssignmentExpression" && parent.left === page) return false;
  if (parent.type !== "MemberExpression") return !ONLY_TESTED.has(parent.type);

  return CURSORS.has(nameOfKey(parent.property) ?? "");
}

function isPage(context: Context, node: ESTree.Node): boolean {
  const page = withoutTypes(node);

  if (isListCall(context, page)) return true;
  if (page.type !== "Identifier") return false;

  const variable = variableOf(context, page);

  return (
    variable !== null &&
    (variable.defs.some(
      ({ node: declared }) =>
        declared.type === "VariableDeclarator" &&
        declared.init !== null &&
        isPage(context, declared.init),
    ) ||
      variable.references.some(
        ({ identifier: { parent } }) =>
          parent?.type === "AssignmentExpression" && isListCall(context, parent.right),
      ))
  );
}

function isPageList(context: Context, node: ESTree.Node): boolean {
  const list = sourceOf(context, node);

  if (list.type === "MemberExpression") {
    return !CURSORS.has(nameOfKey(list.property) ?? "") && isPage(context, list.object);
  }

  return list.type === "Identifier" && isPage(context, list);
}

type Filled = "empty" | "filled" | null;

function filledBy(context: Context, node: ESTree.Node): Filled {
  const test = sourceOf(context, node);

  if (test.type === "UnaryExpression" && test.operator === "!") {
    const inner = filledBy(context, test.argument);

    return inner === "empty" ? "filled" : inner === "filled" ? "empty" : null;
  }

  if (test.type === "MemberExpression") {
    const isSize = ["length", "size"].includes(nameOfKey(test.property) ?? "");

    return isSize && isPageList(context, test.object) ? "filled" : null;
  }

  if (test.type !== "BinaryExpression") return null;

  const isLeft = filledBy(context, test.left) === "filled";

  if (!isLeft && filledBy(context, test.right) !== "filled") return null;
  if (SMALLER.has(test.operator)) return isLeft ? "empty" : "filled";
  if (LARGER.has(test.operator)) return isLeft ? "filled" : "empty";

  const bound = isLeft ? test.right : test.left;
  const isZero = bound.type === "Literal" && bound.value === 0;

  return isZero === ["===", "=="].includes(test.operator) ? "empty" : "filled";
}

function decidedBy(
  context: Context,
  node: ESTree.Node,
  joined: "||" | "&&",
  sought: Filled,
): boolean {
  const test = withoutTypes(node);

  return test.type === "LogicalExpression" && test.operator === joined
    ? [test.left, test.right].some((side) => decidedBy(context, side, joined, sought))
    : filledBy(context, test) === sought;
}

function exits(statement: ESTree.Node | null): boolean {
  if (statement === null) return false;

  return statement.type === "BlockStatement"
    ? statement.body.some((inner) => exits(inner))
    : EXITS.has(statement.type);
}

export const pageCursorReadRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a walk of a file listing that ends without its cursor." },
    messages: {
      dropped:
        "Read the cursor of this page. R2 may answer an empty page that still has a cursor, so an empty page is not the end of the list. Go on until cursor is null, or use a walk of src/core/stored-files/file-pages.ts.",
    },
  },
  createOnce(context) {
    const judgeLoop = (
      node: ESTree.WhileStatement | ESTree.DoWhileStatement | ESTree.ForStatement,
    ): void => {
      const { test } = node;

      if (test !== null && decidedBy(context, test, "&&", "filled")) {
        context.report({ node: test, messageId: "dropped" });
      }
    };

    return {
      WhileStatement: judgeLoop,
      DoWhileStatement: judgeLoop,
      ForStatement: judgeLoop,
      IfStatement({ test, consequent, alternate }) {
        if (
          (exits(consequent) && decidedBy(context, test, "||", "empty")) ||
          (exits(alternate) && decidedBy(context, test, "&&", "filled"))
        ) {
          context.report({ node: test, messageId: "dropped" });
        }
      },
      ConditionalExpression({ test, consequent, alternate }) {
        const goesOn = (branch: ESTree.Node): boolean =>
          /\b(?:cursor|truncated)\b/u.test(context.sourceCode.getText(branch));

        if (
          (goesOn(alternate) && decidedBy(context, test, "||", "empty")) ||
          (goesOn(consequent) && decidedBy(context, test, "&&", "filled"))
        ) {
          context.report({ node: test, messageId: "dropped" });
        }
      },
      VariableDeclarator(node) {
        if (isListCall(context, node.init) && !takesCursor(context, node.id)) {
          context.report({ node, messageId: "dropped" });
        }
      },
      AssignmentExpression(node) {
        if (isListCall(context, node.right) && !takesCursor(context, node.left)) {
          context.report({ node, messageId: "dropped" });
        }
      },
      MemberExpression(node) {
        const name = nameOfKey(node.property) ?? "";

        if (name === "then" && isListCall(context, node.object)) {
          const [next] = node.parent.type === "CallExpression" ? node.parent.arguments : [];

          if (next?.type === "ArrowFunctionExpression" && !takesCursor(context, next.params[0])) {
            context.report({ node, messageId: "dropped" });
          }
        } else if (
          withoutTypes(node.object).type === "AwaitExpression" &&
          isListCall(context, node.object) &&
          !CURSORS.has(name)
        ) {
          context.report({ node, messageId: "dropped" });
        }
      },
    };
  },
});
