import type { Context, ESTree } from "@oxlint/plugins";

import {
  bindingOf,
  bodyOf,
  importedText,
  initOf,
  isPause,
  isSame,
  namesIn,
  reaches,
} from "./tool-calls.ts";
import { calledMethod, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
const CLOCKS: ReadonlySet<string | null> = new Set(["aborted", "throwIfAborted"]);
const EXITS: ReadonlySet<string> = new Set(["BreakStatement", "ReturnStatement", "ThrowStatement"]);
const TAKES: ReadonlySet<string | null> = new Set(["clear", "delete", "pop", "shift", "splice"]);
const SIZES: ReadonlySet<string | null> = new Set(["length", "size"]);
const STEPS: ReadonlySet<string> = new Set(["+", "-"]);
const EQUALS: ReadonlySet<string> = new Set(["!==", "==="]);
const IMPORTED_CLOCK = /\.now\(/u;
const LEAVES = /^(?:abort|die|exit|fail|reject)/u;
const COMPARISONS: ReadonlySet<string> = new Set(["<", "<=", ">", ">="]);

function readsClock(context: Context, callee: Node): boolean {
  const body = bodyOf(context, callee);

  return body === null
    ? IMPORTED_CLOCK.test(importedText(context, callee))
    : someWithin(body, (part) => propertyOf(part) === "now");
}

const tellsTime = (context: Context, node: Node): boolean =>
  someWithin(node, (inner) => {
    if (propertyOf(inner) === "now") return true;
    if (inner.type === "CallExpression") return readsClock(context, inner.callee);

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
