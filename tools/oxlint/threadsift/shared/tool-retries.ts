import type { Context, ESTree } from "@oxlint/plugins";

import { bindingOf, bodyOf, importedText, isGlobalCall, isSame, unwrapped } from "./tool-calls.ts";
import { calledMethod, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const MAX_DEPTH = 3;
const VERDICTS: ReadonlySet<string | null> = new Set(["ok", "status"]);
const ONWARD: ReadonlySet<string> = new Set([
  "BreakStatement",
  "ContinueStatement",
  "ReturnStatement",
]);
const IMPORTED_REQUEST = /\bfetch\(/u;
const IMPORTED_HANDLER = /\bcatch\b/u;

interface Answers {
  readonly held: ReadonlySet<string>;
  readonly judged: ReadonlySet<string>;
}

function handlesRejection(chained: Call): boolean {
  const method = calledMethod(chained);

  return method === "catch" || (method === "then" && chained.arguments.length > 1);
}

function isHandled(call: Call, scope: Node): boolean {
  let awaited = false;
  let node: Node = call;

  while (node.parent !== null && !isSame(node, scope)) {
    const parent: Node = node.parent;
    const guards = parent.type === "TryStatement" && parent.handler !== null;
    const isCalled = parent.type === "CallExpression" && parent.callee === node;

    if (parent.type === "AwaitExpression") awaited = true;
    if (guards && awaited && parent.block === node) return true;
    if (isCalled && !awaited && handlesRejection(parent)) return true;
    if (parent.type === "CallExpression" && calledMethod(parent) === "allSettled") return true;

    node = parent;
  }

  return false;
}

function canReject(context: Context, call: Call, scope: Node, depth = MAX_DEPTH): boolean {
  if (isGlobalCall(context, call, "fetch")) return true;

  const body = bodyOf(context, call.callee);

  if (body === null) {
    const text = importedText(context, call.callee);

    return IMPORTED_REQUEST.test(text) && !IMPORTED_HANDLER.test(text);
  }

  if (depth === 0 || isSame(body, scope)) return false;

  return someWithin(
    body,
    (inner) =>
      inner.type === "CallExpression" &&
      !isHandled(inner, body) &&
      canReject(context, inner, scope, depth - 1),
  );
}

function isAttempt(node: Node, call: Call): boolean {
  return someWithin(node, (inner) => isSame(inner, call));
}

function answersOf(context: Context, scope: Node, call: Call): Answers {
  const held = new Set<string>();
  const judged = new Set<string>();
  const keep = (names: Set<string>, pattern: Node): void => {
    someWithin(pattern, (inner) => {
      const name = bindingOf(context, inner);

      if (name !== null) names.add(name);

      return false;
    });
  };
  const bind = (target: Node, value: Node): void => {
    const source = unwrapped(value);

    if (isSame(source, call)) {
      keep(target.type === "Identifier" ? held : judged, target);
    } else if (isJudgement(context, source, { held, judged }, call)) {
      keep(judged, target);
    }
  };

  someWithin(scope, (inner) => {
    if (inner.type === "VariableDeclarator" && inner.init !== null) bind(inner.id, inner.init);
    if (inner.type === "AssignmentExpression") bind(inner.left, inner.right);

    return false;
  });

  return { held, judged };
}

function isJudgement(context: Context, node: Node, answers: Answers, call: Call): boolean {
  const isHeld = (side: Node): boolean => {
    const bare = unwrapped(side);

    return isSame(bare, call) || answers.held.has(bindingOf(context, bare) ?? "");
  };

  return someWithin(node, (inner) => {
    if (inner.type === "MemberExpression") {
      return VERDICTS.has(propertyOf(inner)) && isHeld(inner.object);
    }
    if (inner.type === "CallExpression") return inner.arguments.some((passed) => isHeld(passed));

    return answers.judged.has(bindingOf(context, inner) ?? "");
  });
}

function isBare(context: Context, node: Node, answers: Answers): boolean {
  return someWithin(
    node,
    (inner) =>
      inner.type === "Identifier" &&
      inner.parent.type !== "MemberExpression" &&
      answers.held.has(bindingOf(context, inner) ?? ""),
  );
}

function goesOn(context: Context, scope: Node, way: Node | null): boolean {
  return (
    way !== null &&
    someWithin(
      way,
      (inner) =>
        ONWARD.has(inner.type) ||
        (inner.type === "CallExpression" &&
          FUNCTIONS.has(scope.type) &&
          bodyOf(context, inner.callee) === scope),
    )
  );
}

function decides(context: Context, scope: Node, call: Call): boolean {
  const answers = answersOf(context, scope, call);
  const asks = (test: Node): boolean =>
    isAttempt(test, call) ||
    isJudgement(context, test, answers, call) ||
    isBare(context, test, answers);

  return someWithin(scope, (inner) => {
    if (inner.type === "ConditionalExpression") return asks(inner.test);
    if (
      inner.type === "DoWhileStatement" ||
      inner.type === "ForStatement" ||
      inner.type === "WhileStatement"
    ) {
      return inner.test !== null && asks(inner.test);
    }

    return (
      inner.type === "IfStatement" &&
      asks(inner.test) &&
      [inner.consequent, inner.alternate].some((way) => goesOn(context, scope, way))
    );
  });
}

export function unretried(context: Context, scope: Node): ReadonlyArray<Call> {
  const found: Array<Call> = [];

  someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression" || isHandled(inner, scope)) return false;
    if (canReject(context, inner, scope) && decides(context, scope, inner)) found.push(inner);

    return false;
  });

  return found;
}
