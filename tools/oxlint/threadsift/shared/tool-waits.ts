import type { Context, ESTree } from "@oxlint/plugins";

import { bindingOf, bodyOf, initOf, isPause, isSame, namesIn, reaches } from "./tool-calls.ts";
import { calledMethod, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Loop = ESTree.DoWhileStatement | ESTree.ForStatement | ESTree.WhileStatement;
const CLOCKS: ReadonlySet<string | null> = new Set(["aborted", "throwIfAborted"]);
const EXITS: ReadonlySet<string> = new Set(["BreakStatement", "ReturnStatement", "ThrowStatement"]);
const TAKES: ReadonlySet<string | null> = new Set(["clear", "delete", "pop", "shift", "splice"]);
const SIZES: ReadonlySet<string | null> = new Set(["length", "size"]);
const SUMS: ReadonlySet<string> = new Set(["+", "+=", "-", "-="]);
const STEPS: ReadonlySet<string> = new Set(["+", "-"]);
const EQUALS: ReadonlySet<string> = new Set(["!==", "==="]);
const LEAVES = /^(?:abort|die|exit|fail|reject)/u;
const COMPARISONS: ReadonlySet<string> = new Set(["<", "<=", ">", ">="]);

const tellsTime = (context: Context, node: Node): boolean =>
  someWithin(node, (inner) => {
    if (propertyOf(inner) === "now") return true;

    const init = inner.type === "Identifier" ? initOf(context, inner) : null;

    return init !== null && someWithin(init, (part) => propertyOf(part) === "now");
  });

function goesOut(context: Context, way: Node): boolean {
  return someWithin(way, (inner) => {
    if (EXITS.has(inner.type)) return true;
    if (inner.type !== "CallExpression") return false;

    const body = bodyOf(context, inner.callee);
    const name = inner.callee.type === "Identifier" ? inner.callee.name : calledMethod(inner);

    return body === null
      ? LEAVES.test(name ?? "")
      : someWithin(body, (part) => part.type === "ThrowStatement") ||
          reaches(context, body, (part) => LEAVES.test(calledMethod(part) ?? ""));
  });
}

function leaves(context: Context, comparison: Node, scope: Node): boolean {
  for (
    let node: Node = comparison;
    node.parent !== null && !isSame(node, scope);
    node = node.parent
  ) {
    const { parent } = node;

    if (FUNCTIONS.has(parent.type)) return true;
    if (parent.type === "IfStatement" && parent.test === node) {
      return [parent.consequent, parent.alternate].some(
        (way) => way !== null && goesOut(context, way),
      );
    }
  }

  return true;
}

export function endsByClock(context: Context, scope: Node, depth = 2): boolean {
  return someWithin(scope, (inner) => {
    if (inner.type === "BinaryExpression" && COMPARISONS.has(inner.operator)) {
      return tellsTime(context, inner) && leaves(context, inner, scope);
    }
    if (CLOCKS.has(propertyOf(inner))) return true;
    if (inner.type !== "CallExpression" || depth === 0) return false;

    const body = bodyOf(context, inner.callee);

    return body !== null && !isSame(body, scope) && endsByClock(context, body, depth - 1);
  });
}

export const pausesIn = (context: Context, node: Node): boolean =>
  someWithin(node, (inner) => inner.type === "AwaitExpression" && isPause(context, inner.argument));

export function pausesBy(context: Context, scope: Node, amount: Node): boolean {
  const same = (part: Node): boolean =>
    (amount.type === "Identifier" && part.type === "Identifier" && part.name === amount.name) ||
    (amount.type === "Literal" && part.type === "Literal" && part.value === amount.value);

  return someWithin(
    scope,
    (inner) =>
      isPause(context, inner) &&
      "arguments" in inner &&
      inner.arguments.some((passed) => someWithin(passed, same)),
  );
}

export function countedIn(context: Context, loop: Loop): Node | null {
  const { test } = loop;

  if (
    test !== null &&
    someWithin(test, (part) => part.type === "BinaryExpression" && part.operator === "/")
  ) {
    return test;
  }

  let counted: Node | null = null;

  someWithin(loop, (inner) => {
    if (inner.type !== "AssignmentExpression") return false;

    const step =
      inner.operator === "=" && inner.right.type === "BinaryExpression" ? inner.right : inner;

    if (!SUMS.has(step.operator) || !pausesBy(context, loop, step.right)) return false;

    counted = inner;

    return true;
  });

  return counted;
}

function countersOf(context: Context, scope: Node): ReadonlySet<string> {
  const names = new Set<string>();
  const add = (node: Node): void => {
    const name = bindingOf(context, node);

    if (name !== null) names.add(name);
  };

  someWithin(scope, (inner) => {
    if (inner.type === "UpdateExpression") add(inner.argument);
    if (
      inner.type === "AssignmentExpression" &&
      (inner.operator === "+=" ||
        inner.operator === "-=" ||
        (inner.right.type === "BinaryExpression" && STEPS.has(inner.right.operator)))
    ) {
      add(inner.left);
    }
    if (inner.type === "CallExpression" && bodyOf(context, inner.callee) === scope) {
      for (const passed of inner.arguments) {
        if (passed.type === "BinaryExpression" && STEPS.has(passed.operator)) add(passed.left);
      }
    }

    return false;
  });

  return names;
}

export function isBounded(context: Context, scope: Node): boolean {
  const counters = countersOf(context, scope);
  const isTaken = (side: Node): boolean => {
    if (side.type !== "MemberExpression" || !SIZES.has(propertyOf(side))) return false;

    const list = context.sourceCode.getText(side.object);

    return someWithin(
      scope,
      (inner) =>
        inner.type === "CallExpression" &&
        TAKES.has(calledMethod(inner)) &&
        inner.callee.type === "MemberExpression" &&
        context.sourceCode.getText(inner.callee.object) === list,
    );
  };

  return someWithin(scope, (part) => {
    if ("test" in part && part.test?.type === "UpdateExpression") return true;
    if (part.type !== "BinaryExpression") return false;
    if (!COMPARISONS.has(part.operator) && !EQUALS.has(part.operator)) return false;

    return (
      [part.left, part.right].some(
        (side) => [...namesIn(context, side)].some((name) => counters.has(name)) || isTaken(side),
      ) && leaves(context, part, scope)
    );
  });
}
