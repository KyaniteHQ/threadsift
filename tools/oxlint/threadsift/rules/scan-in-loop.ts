import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  enclosing,
  FUNCTIONS,
  keyOf,
  LOOPS,
  namesWithin,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const SEARCHES: ReadonlySet<string> = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
]);

const LOOKUPS: ReadonlySet<string> = new Set(["includes", "indexOf", "lastIndexOf"]);

const WALKS: ReadonlySet<string> = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "flatMap",
  "forEach",
  "map",
  "reduce",
  "some",
]);

const LISTS: ReadonlySet<string> = new Set(["Array", "ReadonlyArray"]);

const LIST_MAKERS: ReadonlySet<string | null> = new Set([
  "concat",
  "entries",
  "filter",
  "flat",
  "flatMap",
  "from",
  "keys",
  "map",
  "split",
  "toReversed",
  "toSorted",
  "values",
]);

const STEPS: ReadonlySet<string> = new Set([...LOOPS, ...FUNCTIONS]);

const CONSTANT = /^[A-Z][\dA-Z_]*$/u;

function rootOf(node: Node): string | null {
  if (node.type === "Identifier") return node.name;

  if (node.type === "CallExpression") {
    const [given] = node.arguments;
    const root = rootOf(node.callee);

    return (root === "Object" || root === "Array") && given !== undefined ? rootOf(given) : root;
  }

  return node.type === "MemberExpression" ? rootOf(node.object) : null;
}

function walkedBy(callable: Node): Node | null {
  const { parent } = callable;

  return parent?.type === "CallExpression" &&
    parent.arguments.some((argument) => argument === callable) &&
    parent.callee.type === "MemberExpression" &&
    WALKS.has(propertyOf(parent.callee) ?? "")
    ? parent.callee.object
    : null;
}

interface Loop {
  readonly body: Node;
  readonly walked: Node | null;
}

function loopAround(node: Node): Loop | null {
  const step = enclosing(node, STEPS);

  if (step === null) return null;

  if (FUNCTIONS.has(step.type)) {
    const walked = walkedBy(step);

    return walked === null ? null : { body: step, walked };
  }

  return { body: step, walked: step.type === "ForOfStatement" ? step.right : null };
}

function declares(scope: Node, name: string): boolean {
  return someWithin(
    scope,
    (inner) =>
      (inner.type === "VariableDeclarator" && namesWithin(inner.id, name)) ||
      ("params" in inner && inner.params.some((parameter) => namesWithin(parameter, name))),
  );
}

function isFixedList(made: Node): boolean {
  return (
    made.type === "ArrayExpression" && made.elements.every((each) => each?.type !== "SpreadElement")
  );
}

function isFixed(context: Context, node: Node | null): boolean {
  if (node === null) return false;

  const root = rootOf(node);

  return (root !== null && CONSTANT.test(root)) || isFixedList(resolved(context, node));
}

function isValue(node: Node): boolean {
  return node.type !== "Literal" && !(node.type === "Identifier" && node.name === "undefined");
}

function comparesTwoValues(node: Node): boolean {
  return (
    node.type === "BinaryExpression" &&
    ["===", "!=="].includes(node.operator) &&
    isValue(node.left) &&
    isValue(node.right)
  );
}

function isListType(node: Node | null | undefined): boolean {
  if (node?.type === "TSTypeAnnotation") return isListType(node.typeAnnotation);

  if (node?.type === "TSArrayType" || node?.type === "TSTupleType") return true;

  if (node?.type === "TSTypeOperator") return isListType(node.typeAnnotation);

  if (node?.type !== "TSTypeReference" || node.typeName.type !== "Identifier") return false;

  return (
    LISTS.has(node.typeName.name) ||
    (node.typeName.name === "Readonly" && isListType(node.typeArguments?.params[0]))
  );
}

function isListField(context: Context, name: string | null): boolean {
  return (
    name !== null &&
    someWithin(
      context.sourceCode.ast,
      (inner) =>
        (inner.type === "TSPropertySignature" || inner.type === "PropertyDefinition") &&
        keyOf(inner) === name &&
        isListType(inner.typeAnnotation),
    )
  );
}

function isList(context: Context, node: Node): boolean {
  const made = resolved(context, node);

  if (made.type === "ArrayExpression" || LIST_MAKERS.has(calledMethod(made))) return true;

  if (made.type === "MemberExpression") return isListField(context, propertyOf(made));

  if (made.type !== "Identifier") return false;

  const declared = definitionOf(context, made)?.name;

  if (declared?.type !== "Identifier") return false;

  return isListType(declared.typeAnnotation) || isListField(context, made.name);
}

function isSearch(context: Context, method: string, list: Node, test: Node): boolean {
  if (LOOKUPS.has(method)) return isValue(test) && isList(context, list);

  return SEARCHES.has(method) && someWithin(resolved(context, test), comparesTwoValues);
}

interface Use {
  readonly around: Loop | null;
  readonly node: Node;
  readonly list: Node;
}

function parameterAt(helper: Node, name: string): number {
  return "params" in helper
    ? helper.params.findIndex((each) => each.type === "Identifier" && each.name === name)
    : -1;
}

function usesOfHelper(context: Context, helper: Node, list: Node): ReadonlyArray<Use> {
  const uses: Array<Use> = [];
  const { parent } = helper;
  const name =
    parent?.type === "VariableDeclarator" ? parent.id : "id" in helper ? helper.id : null;

  if (name === null) return [];

  const at = parameterAt(helper, rootOf(list) ?? "");

  someWithin(context.sourceCode.ast, (inner) => {
    if (inner.type !== "Identifier" || inner.parent?.type !== "CallExpression") return false;

    const call = inner.parent;

    if (resolved(context, inner) !== helper) return false;

    if (call.callee === inner) {
      uses.push({ around: loopAround(call), node: call, list: call.arguments[at] ?? list });
    } else if (call.callee.type === "MemberExpression" && WALKS.has(calledMethod(call) ?? "")) {
      uses.push({ around: { body: helper, walked: call.callee.object }, node: call, list });
    }

    return false;
  });

  return uses;
}

export const scanInLoopRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a search through one list for each element of another.",
    },
    messages: {
      scan: "This searches the whole of {{name}} again for each element of the loop, so the work grows with the product of both lengths. Put {{name}} into a Map or a Set before the loop.",
    },
  },
  createOnce(context) {
    const checkIn = (node: Node, searched: Node, loop: Loop) => {
      const name = rootOf(searched);

      if (name === null || declares(loop.body, name)) return;

      if (!isFixed(context, searched) && !isFixed(context, loop.walked)) {
        context.report({ node, messageId: "scan", data: { name } });
      }
    };

    const check = (node: Node, searched: Node) => {
      const loop = loopAround(node);

      if (loop !== null) {
        checkIn(node, searched, loop);

        return;
      }

      const helper = enclosing(node, FUNCTIONS);
      const name = rootOf(searched);

      if (helper === null || name === null) return;

      if (declares(helper, name) && parameterAt(helper, name) === -1) return;

      for (const use of usesOfHelper(context, helper, searched)) {
        if (use.around !== null) checkIn(use.node, use.list, use.around);
      }
    };

    return {
      CallExpression(call) {
        const { callee } = call;
        const [test] = call.arguments;

        if (callee.type !== "MemberExpression" || test === undefined) return;

        const method = propertyOf(callee) ?? "";

        if (isSearch(context, method, callee.object, test)) check(call, callee.object);
      },
      ForOfStatement(loop) {
        if (
          someWithin(
            loop.body,
            (inner) => inner.type === "IfStatement" && comparesTwoValues(inner.test),
          )
        ) {
          check(loop, loop.right);
        }
      },
    };
  },
});
