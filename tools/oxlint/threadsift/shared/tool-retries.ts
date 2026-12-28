import type { Context, ESTree } from "@oxlint/plugins";

import { bindingOf, bodyOf, importedText, isGlobalCall, isSame, unwrapped } from "./tool-calls.ts";
import { calledMethod, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const MAX_DEPTH = 3;
const CHAINS: ReadonlySet<string | null> = new Set(["catch", "finally", "then"]);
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

interface Loop {
  readonly context: Context;
  readonly scope: Node;
  readonly retries: boolean;
}

function leaves(loop: Loop, statement: Node, inside: boolean): boolean {
  const { context, scope } = loop;

  if (statement.type === "ThrowStatement") return true;
  if (statement.type === "ExpressionStatement") {
    const { expression } = statement;

    return expression.type === "CallExpression" && propertyOf(expression.callee) === "exit";
  }
  if (statement.type === "BreakStatement") return inside;
  if (statement.type === "ReturnStatement") {
    return (
      inside &&
      !(
        statement.argument !== null &&
        someWithin(
          statement.argument,
          (inner) => inner.type === "CallExpression" && bodyOf(context, inner.callee) === scope,
        )
      )
    );
  }
  if (statement.type === "IfStatement") {
    return (
      statement.alternate !== null &&
      leaves(loop, statement.consequent, inside) &&
      leaves(loop, statement.alternate, inside)
    );
  }
  if (statement.type !== "BlockStatement") return false;

  for (const each of statement.body) {
    if (leaves(loop, each, inside)) return true;
    if (someWithin(each, (inner) => ONWARD.has(inner.type))) return false;
  }

  return false;
}

function triesAgain(loop: Loop, handler: Node, inside: boolean): boolean {
  return !leaves(loop, handler, inside);
}

function handlesRejection(loop: Loop, chained: Call): boolean {
  const method = calledMethod(chained);
  const [first, second] = chained.arguments;
  const handler = method === "catch" ? first : method === "then" ? second : undefined;

  if (handler === undefined) return false;

  const body = bodyOf(loop.context, handler);

  if (body === null || !("body" in body) || body.body === null) return true;

  const block = body.body;

  return Array.isArray(block) || typeof block !== "object" || !("type" in block)
    ? true
    : triesAgain(loop, block, false);
}

function isHandled(loop: Loop, call: Call): boolean {
  let awaited = false;
  let node: Node = call;
  let nested = false;

  while (node.parent !== null && !isSame(node, loop.scope)) {
    const parent: Node = node.parent;
    const guards = parent.type === "TryStatement" && parent.handler !== null;
    const isCalled = parent.type === "CallExpression" && parent.callee === node;

    if (FUNCTIONS.has(parent.type) && !isSame(parent, loop.scope)) nested = true;
    if (parent.type === "AwaitExpression") awaited = true;
    const caught = guards && awaited && parent.block === node ? parent.handler : null;

    if (caught !== null && triesAgain(loop, caught.body, loop.retries && !nested)) return true;
    if (isCalled && !awaited && handlesRejection(loop, parent)) return true;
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

  const helper = { context, scope: body, retries: false };

  return someWithin(
    body,
    (inner) =>
      inner.type === "CallExpression" &&
      !isHandled(helper, inner) &&
      canReject(context, inner, scope, depth - 1),
  );
}

function isAttempt(node: Node, call: Call): boolean {
  return someWithin(node, (inner) => isSame(inner, call));
}

function beforeChain(value: Node): Node {
  const source = unwrapped(value);

  return source.type === "CallExpression" &&
    source.callee.type === "MemberExpression" &&
    CHAINS.has(calledMethod(source))
    ? beforeChain(source.callee.object)
    : source;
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
    const source = beforeChain(value);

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
  const loop = { context, scope, retries: true };

  someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression" || isHandled(loop, inner)) return false;
    if (canReject(context, inner, scope) && decides(context, scope, inner)) found.push(inner);

    return false;
  });

  return found;
}
