import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { methodOf, nameOfKey, sourceOf, withoutTypes } from "../shared/const-source.ts";

type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

const COLLECTIONS = new Set(["Set", "Map"]);

const LOOPS = new Set([
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

function isCallable(node: ESTree.Node): node is Callable {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

function nameOf(owner: Callable): string | null {
  if (owner.type !== "ArrowFunctionExpression" && owner.id !== null) return owner.id.name;

  const { parent } = owner;

  if (parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") {
    return nameOfKey(parent.key);
  }

  return parent.type === "VariableDeclarator" && parent.id.type === "Identifier"
    ? parent.id.name
    : null;
}

function calledName(callee: ESTree.Node): string | null {
  if (callee.type === "Identifier") return callee.name;

  return callee.type === "MemberExpression" && callee.object.type === "ThisExpression"
    ? nameOfKey(callee.property)
    : null;
}

function calledOwner(call: ESTree.CallExpression): Callable | null {
  const name = calledName(call.callee);
  let at: ESTree.Node | null = name === null ? null : call.parent;

  while (at !== null) {
    if (isCallable(at) && nameOf(at) === name) return at;

    at = at.parent;
  }

  return null;
}

function boundNames(pattern: ESTree.Node): ReadonlyArray<string> {
  if (pattern.type === "Identifier") return [pattern.name];
  if (pattern.type === "AssignmentPattern") return boundNames(pattern.left);
  if (pattern.type !== "ObjectPattern") return [];

  return pattern.properties.flatMap((property) =>
    boundNames(property.type === "RestElement" ? property.argument : property.value),
  );
}

function rootName(node: ESTree.Node): string | null {
  const bare = withoutTypes(node);

  if (bare.type === "MemberExpression") return rootName(bare.object);

  return bare.type === "Identifier" ? bare.name : null;
}

function spreadNames(elements: ReadonlyArray<ESTree.Node | null>): ReadonlyArray<string> {
  return elements.flatMap((element) =>
    element?.type === "SpreadElement" ? (rootName(element.argument) ?? []) : [],
  );
}

function copied(context: Context, value: ESTree.Node): ReadonlyArray<string> {
  const made = sourceOf(context, value);

  if (made.type === "ConditionalExpression") {
    return [made.consequent, made.alternate].flatMap((arm) => copied(context, arm));
  }

  if (made.type === "LogicalExpression") {
    return [made.left, made.right].flatMap((arm) => copied(context, arm));
  }

  if (made.type === "ArrayExpression") {
    return made.elements.length < 2 ? [] : spreadNames(made.elements);
  }

  if (made.type === "NewExpression") {
    const [content] = made.arguments;

    return content !== undefined && COLLECTIONS.has(rootName(made.callee) ?? "")
      ? copied(context, content)
      : [];
  }

  if (made.type === "ObjectExpression") {
    const isKeyed = made.properties.some(
      (property) => property.type === "Property" && property.computed,
    );

    return [
      ...(isKeyed ? spreadNames(made.properties) : []),
      ...made.properties.flatMap((property) =>
        property.type === "Property" ? copied(context, property.value) : [],
      ),
    ];
  }

  return made.type === "CallExpression" &&
    methodOf(made) === "concat" &&
    made.callee.type === "MemberExpression"
    ? [rootName(made.callee.object)].filter((name) => name !== null)
    : [];
}

function repeats(node: ESTree.Node): boolean {
  let at: ESTree.Node | null = node.parent;

  while (at !== null && !isCallable(at)) {
    if (LOOPS.has(at.type)) return true;

    at = at.parent;
  }

  return false;
}

export const noGrowingCopyRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a repeated step that copies the list it grows." },
    messages: {
      copied:
        "Each step copies the whole list that it got, so n steps cost n times n. Keep one list outside the recursion and push to it, or loop.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const owner = calledOwner(node);

        if (owner === null) return;

        const own = new Set(owner.params.flatMap((parameter) => boundNames(parameter)));

        for (const argument of node.arguments) {
          if (copied(context, argument).some((name) => own.has(name))) {
            context.report({ node: argument, messageId: "copied" });
          }
        }
      },
      AssignmentExpression(node) {
        if (node.left.type !== "Identifier" || !repeats(node)) return;

        if (copied(context, node.right).includes(node.left.name)) {
          context.report({ node, messageId: "copied" });
        }
      },
    };
  },
});
