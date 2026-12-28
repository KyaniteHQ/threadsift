import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { refersTo, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  enclosing,
  FUNCTIONS,
  keyOf,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

interface Caught {
  readonly context: Context;
  readonly param: Node | null;
}

interface Walk {
  readonly seen: boolean;
  readonly ended: boolean;
  readonly blind: Node | null;
}

function readsAbort(test: Node): boolean {
  return someWithin(test, (inner) => propertyOf(inner) === "aborted");
}

function ending(seen: boolean, exit: Node): Walk {
  return { seen, ended: true, blind: seen ? null : exit };
}

function walkBranches(branches: ReadonlyArray<Walk>, seen: boolean): Walk {
  const open = branches.filter(({ ended }) => !ended);

  return {
    seen: seen || (open.length > 0 && open.every((branch) => branch.seen)),
    ended: open.length === 0,
    blind: branches.find(({ blind }) => blind !== null)?.blind ?? null,
  };
}

function walkIf(statement: ESTree.IfStatement, caught: Caught, before: boolean): Walk {
  const { test, consequent, alternate } = statement;
  const seen = before || reads(test, caught);
  const then = walk(consequent, caught, seen || readsAbort(test));
  const otherwise =
    alternate === null ? { seen, ended: false, blind: null } : walk(alternate, caught, seen);

  return walkBranches([then, otherwise], seen);
}

function walkTry(statement: ESTree.TryStatement, caught: Caught, before: boolean): Walk {
  const { block, handler, finalizer } = statement;
  const inner = walk(block, caught, before);
  const paths = handler === null ? [inner] : [inner, walk(handler.body, caught, before)];
  const joined = walkBranches(paths, before);

  if (finalizer === null || joined.ended) return joined;

  const last = walk(finalizer, caught, joined.seen);

  return { ...last, blind: joined.blind ?? last.blind };
}

function walkSwitch(statement: ESTree.SwitchStatement, caught: Caught, before: boolean): Walk {
  const seen = before || reads(statement.discriminant, caught);
  const cases = statement.cases.map(({ consequent }) => walkList(consequent, caught, seen));

  return { ...walkBranches([...cases, { seen, ended: false, blind: null }], seen), ended: false };
}

function walkList(statements: ReadonlyArray<Node>, caught: Caught, before: boolean): Walk {
  let state: Walk = { seen: before, ended: false, blind: null };

  for (const statement of statements) {
    const next = walk(statement, caught, state.seen);

    state = { ...next, blind: state.blind ?? next.blind };

    if (state.ended) break;
  }

  return state;
}

function drops(statement: Node): boolean {
  return (
    statement.type === "ExpressionStatement" &&
    statement.expression.type === "UnaryExpression" &&
    statement.expression.operator === "void" &&
    statement.expression.argument.type === "Identifier"
  );
}

function reads(node: Node, { context, param }: Caught): boolean {
  return param !== null && !drops(node) && refersTo(context, node, param);
}

const EXITS: ReadonlySet<string> = new Set([
  "ReturnStatement",
  "ThrowStatement",
  "BreakStatement",
  "ContinueStatement",
]);

function walk(statement: Node, caught: Caught, before: boolean): Walk {
  if (statement.type === "BlockStatement") return walkList(statement.body, caught, before);

  if (statement.type === "IfStatement") return walkIf(statement, caught, before);

  if (statement.type === "TryStatement") return walkTry(statement, caught, before);

  if (statement.type === "SwitchStatement") return walkSwitch(statement, caught, before);

  const seen = before || reads(statement, caught);

  return EXITS.has(statement.type) ? ending(seen, statement) : { seen, ended: false, blind: null };
}

function blindExit(context: Context, body: Node, param: Node | null | undefined): Node | null {
  if (param !== null && param !== undefined && param.type !== "Identifier") return null;

  const caught = { context, param: param ?? null };

  if (body.type !== "BlockStatement") return reads(body, caught) ? null : body;

  const { blind, ended, seen } = walkList(body.body, caught, false);

  return blind ?? (ended || seen ? null : body);
}

const DECODERS: ReadonlySet<string> = new Set([
  "JSON.parse",
  "decodeURI",
  "decodeURIComponent",
  "atob",
  "Uint8Array.fromBase64",
  "Uint8Array.fromHex",
  "TextDecoder",
  "URL",
  "RegExp",
]);

function pathOf(callee: Node): string {
  if (callee.type === "Identifier") return callee.name;

  return callee.type === "MemberExpression" && callee.object.type === "Identifier"
    ? `${callee.object.name}.${propertyOf(callee) ?? ""}`
    : "";
}

function decodesText(context: Context, call: ESTree.CallExpression): boolean {
  if (calledMethod(call) !== "decode" || call.callee.type !== "MemberExpression") return false;

  const receiver = resolved(context, call.callee.object);

  return receiver.type === "NewExpression" && pathOf(receiver.callee) === "TextDecoder";
}

function mayThrowMore(context: Context, node: Node): boolean {
  if (node.type === "AwaitExpression" || node.type === "ThrowStatement") return true;

  if (node.type === "CallExpression") {
    return !decodesText(context, node) && !DECODERS.has(pathOf(node.callee));
  }

  return node.type === "NewExpression" && !DECODERS.has(pathOf(node.callee));
}

function onlyDecodes(context: Context, block: Node): boolean {
  return !someWithin(block, (node) => mayThrowMore(context, node));
}

const OUTCOMES: ReadonlySet<unknown> = new Set(["fulfilled", "rejected"]);

function asksOutcome(node: Node): boolean {
  if (node.type === "SwitchCase") {
    return node.test?.type === "Literal" && OUTCOMES.has(node.test.value);
  }

  return (
    node.type === "BinaryExpression" &&
    [node.left, node.right].some((side) => side.type === "Literal" && OUTCOMES.has(side.value))
  );
}

function readsReason(node: Node): boolean {
  if (node.type === "MemberExpression") return propertyOf(node) === "reason";

  return (
    node.type === "ObjectPattern" &&
    node.properties.some((each) => each.type === "Property" && keyOf(each) === "reason")
  );
}

function handsOn(scope: Node, results: string): boolean {
  return someWithin(scope, (inner) => {
    const passed =
      inner.type === "CallExpression"
        ? inner.arguments
        : inner.type === "ReturnStatement"
          ? [inner.argument]
          : [];

    return passed.some((each) => each?.type === "Identifier" && each.name === results);
  });
}

function unreadRejection(context: Context, call: ESTree.CallExpression): Node | null {
  if (pathOf(call.callee) !== "Promise.allSettled") return null;

  const scope = enclosing(call, FUNCTIONS) ?? context.sourceCode.ast;
  const holder = call.parent.type === "AwaitExpression" ? call.parent.parent : null;

  const results =
    holder?.type === "VariableDeclarator" && holder.id.type === "Identifier"
      ? holder.id.name
      : null;

  if (results !== null && handsOn(scope, results)) return null;
  if (someWithin(scope, readsReason)) return null;

  let asked: Node | null = null;

  someWithin(scope, (inner) => {
    if (asksOutcome(inner)) asked = inner;

    return false;
  });

  return asked;
}

function isHeldElsewhere(call: ESTree.CallExpression): boolean {
  const { parent, callee } = call;
  const receiver = callee.type === "MemberExpression" ? callee.object : null;

  const unwatched =
    parent.type === "ExpressionStatement" ||
    (parent.type === "UnaryExpression" && parent.operator === "void");

  return (
    unwatched &&
    (receiver?.type === "Identifier" ||
      (receiver?.type === "CallExpression" &&
        calledMethod(receiver) === "resolve" &&
        receiver.arguments[0]?.type === "Identifier"))
  );
}

function rejectionHandler(context: Context, call: ESTree.CallExpression): Node | null {
  const [first, second] = call.arguments;
  const method = calledMethod(call);
  const handler = method === "catch" ? first : method === "then" ? second : undefined;

  return handler === undefined ? null : resolved(context, handler);
}

export const caughtErrorReadRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a catch that answers, falls through or throws something else on a path where it never looked at the error, so every failure looks like the expected one.",
    },
    messages: {
      dropped:
        "A rejected result is answered here without its reason, so every failure looks like the expected one. Read result.reason (errorClassOf), log it, or throw it.",
      blind:
        "This path ends the catch without looking at the error, so an unexpected failure gets the same answer as the expected one and leaves no trace. Test the error first (instanceof, errnoCodeOf, refusedBy) and rethrow what you did not expect, or log it through logFailure or reportFailure (src/core/kernel/failure-log.ts).",
    },
  },
  createOnce(context) {
    return {
      CatchClause(clause) {
        if (clause.parent.type === "TryStatement" && onlyDecodes(context, clause.parent.block)) {
          return;
        }

        const blind = blindExit(context, clause.body, clause.param);

        if (blind !== null) context.report({ node: blind, messageId: "blind" });
      },
      CallExpression(call) {
        const unread = unreadRejection(context, call);

        if (unread !== null) context.report({ node: unread, messageId: "dropped" });

        const handler = rejectionHandler(context, call);

        if (
          handler?.type !== "ArrowFunctionExpression" &&
          handler?.type !== "FunctionExpression" &&
          handler?.type !== "FunctionDeclaration"
        ) {
          return;
        }

        if (isHeldElsewhere(call) || handler.body === null) return;

        const blind = blindExit(context, handler.body, handler.params[0]);

        if (blind !== null) {
          const inline = call.arguments.some((argument) => argument === handler);

          context.report({ node: inline ? blind : call, messageId: "blind" });
        }
      },
    };
  },
});
