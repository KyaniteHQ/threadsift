import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  exits,
  functionAround,
  functionOf,
  isFunction,
  literalOf,
  mentions,
  names,
  nodesIn,
  stateHeldAround,
} from "../shared/react-code.ts";

const MESSAGES = /failure|error|outcome|notice|problem|timer|timeout|interval/iu;
const EMPTY = new Set<unknown>([null, ""]);

interface Clear {
  readonly node: Node;
  readonly set: string;
  readonly value: string | null;
  readonly typed: boolean;
}

function clearOf(context: Context, node: Node): Clear | null {
  if (node.type !== "CallExpression") return null;

  const name = calleeName(node) ?? "";
  const { callee } = node;
  const holder =
    callee.type === "MemberExpression" && callee.object.type === "Identifier"
      ? callee.object.name
      : null;

  if (MESSAGES.test(name) || MESSAGES.test(holder ?? "")) return null;

  if (node.arguments.length === 0) {
    return /^(?:clear|forget)(?:[A-Z]|$)/u.test(name)
      ? { node, set: name, value: holder, typed: true }
      : null;
  }

  const given = literalOf(context, node.arguments[0]);
  const state = stateHeldAround(context, node).find(({ set }) => set === name);

  return /^set[A-Z]/u.test(name) && EMPTY.has(given)
    ? { node, set: name, value: state?.value ?? null, typed: given === "" }
    : null;
}

function requestOf(node: Node): Node | null {
  if (node.type === "AwaitExpression") return node.argument;

  return node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    calleeName(node) === "then"
    ? node.callee.object
    : null;
}

function isAbandoned(clear: Node, request: Node): boolean {
  for (let at = clear.parent; at !== null && !isFunction(at); at = at.parent) {
    if (at.range[0] <= request.range[0] && request.range[1] <= at.range[1]) return false;

    if (at.type === "BlockStatement" && exits(at)) return true;
  }

  return false;
}

function namesIn(context: Context, pattern: Node): ReadonlyArray<string> {
  return nodesIn(context, pattern).flatMap((node) =>
    node.type === "Identifier" ? [node.name] : [],
  );
}

function clearsIn(context: Context, root: Node): ReadonlyArray<Clear> {
  return nodesIn(context, root, { nested: false }).flatMap((node) => clearOf(context, node) ?? []);
}

function tests(context: Context, root: Node, answer: ReadonlyArray<string>): boolean {
  return nodesIn(context, root).some(
    (node) =>
      (node.type === "IfStatement" ||
        node.type === "ConditionalExpression" ||
        node.type === "SwitchStatement") &&
      answer.some((name) =>
        names(context, node.type === "SwitchStatement" ? node.discriminant : node.test, name),
      ),
  );
}

export const answerBeforeChangeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to clear what the owner typed before the answer about it is read.",
    },
    messages: {
      unread:
        "This clears state before the answer is read, so a refusal, a conflict or a lost answer also throws away what the owner typed. Read the answer first and clear only after a success.",
      unsent:
        "This clears the field before the request that carries it has been answered, so a lost answer loses what the owner typed. Clear it after the success.",
    },
  },
  createOnce(context) {
    const checkUnread = (rest: ReadonlyArray<Node>, answer: ReadonlyArray<string>): void => {
      const read = rest.findIndex((each) => answer.some((name) => names(context, each, name)));

      if (read >= 0 && !rest.some((each) => tests(context, each, answer))) return;

      for (const statement of read < 0 ? rest : rest.slice(0, read)) {
        if (statement.type !== "ExpressionStatement") continue;

        for (const { node } of clearsIn(context, statement)) {
          context.report({ node, messageId: "unread" });
        }
      }
    };

    return {
      BlockStatement({ body }) {
        for (const [at, statement] of body.entries()) {
          const [declared] = statement.type === "VariableDeclaration" ? statement.declarations : [];

          if (declared?.init?.type === "AwaitExpression") {
            checkUnread(body.slice(at + 1), namesIn(context, declared.id));
          }
        }
      },
      CallExpression(node) {
        const heard = calleeName(node) === "then" ? functionOf(context, node.arguments[0]) : null;
        const [answer] = heard?.params ?? [];

        if (heard?.body?.type === "BlockStatement" && answer !== undefined) {
          checkUnread(heard.body.body, namesIn(context, answer));
        }

        const clear = clearOf(context, node);
        const run = functionAround(node);

        if (clear === null || run === null) return;

        const own = nodesIn(context, run, { nested: false });
        const carried = own.some((each) => {
          const request = each.range[0] > node.range[0] ? requestOf(each) : null;

          return (
            request !== null &&
            !isAbandoned(node, each) &&
            (clear.value === null ? clear.typed : mentions(context, request, clear.value))
          );
        });
        const restored = nodesIn(context, run).some(
          (each) =>
            each.type === "CallExpression" &&
            each.range[0] > node.range[0] &&
            calleeName(each) === clear.set &&
            each.arguments.length > 0 &&
            !EMPTY.has(literalOf(context, each.arguments[0])),
        );

        if (carried && !restored) context.report({ node, messageId: "unsent" });
      },
      TryStatement({ block, finalizer }) {
        if (finalizer === null) return;

        for (const { node, typed, value } of clearsIn(context, finalizer)) {
          const sent = nodesIn(context, block, { nested: false }).some((each) => {
            const request = requestOf(each);

            return request !== null && (value === null || mentions(context, request, value));
          });

          if (typed && sent) context.report({ node, messageId: "unread" });
        }
      },
    };
  },
});
