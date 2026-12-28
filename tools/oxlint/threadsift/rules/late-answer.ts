import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  functionsAround,
  isFunction,
  memberName,
  nodesIn,
  textOf,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import {
  carriesRead,
  isAwaitedBy,
  isGuardedAfter,
  isInCatch,
  isUpdate,
  setterOf,
} from "../shared/state-setters.ts";
import { requestIn } from "../shared/web-requests.ts";

const SETTLERS = new Set(["then", "catch"]);

function endsWithNext(context: Context, signal: Node): boolean {
  const source = valueOf(context, signal);

  if (source.type === "CallExpression") return calledName(source) === "take";

  if (source.type === "ObjectExpression") {
    return source.properties.some(
      (property) => property.type === "Property" && endsWithNext(context, property.value),
    );
  }

  return (
    source.type === "MemberExpression" &&
    memberName(source) === "signal" &&
    functionsAround(signal).some((owner) =>
      bodyNodes(owner).some(
        (node) =>
          node.type === "ReturnStatement" &&
          node.argument !== null &&
          isFunction(node.argument) &&
          textOf(context, node.argument).includes(`${textOf(context, source.object)}.abort(`),
      ),
    )
  );
}

function endsWhenReplaced(context: Context, read: ESTree.CallExpression): boolean {
  return read.arguments.some((argument) => endsWithNext(context, argument));
}

function settersIn(context: Context, owner: FunctionNode): Array<ESTree.CallExpression> {
  return bodyNodes(owner).filter(
    (node): node is ESTree.CallExpression =>
      node.type === "CallExpression" && setterOf(context, node.callee) !== null,
  );
}

function callersGuard(context: Context, call: ESTree.CallExpression, owner: FunctionNode): boolean {
  if (owner.type !== "FunctionDeclaration" || owner.id === null) return false;

  const position = owner.params.findIndex(
    (parameter) =>
      parameter.type === "Identifier" &&
      call.callee.type === "Identifier" &&
      parameter.name === call.callee.name,
  );
  const [variable] = context.sourceCode.getDeclaredVariables(owner);
  const given = (variable?.references ?? []).flatMap(({ identifier: { parent } }) => {
    const argument = parent?.type === "CallExpression" ? parent.arguments[position] : undefined;

    return argument === undefined ? [] : [argument];
  });

  return (
    given.length > 0 &&
    given.every(
      (argument) =>
        isFunction(argument) &&
        settersIn(context, argument).every((each) =>
          isGuardedAfter(context, each, argument, argument.range[0]),
        ),
    )
  );
}

function namesParameter(callback: FunctionNode, call: Node): boolean {
  const names = new Set(
    callback.params.map((each) => (each.type === "Identifier" ? each.name : "")),
  );

  return [...nodesIn(call)].some((node) => node.type === "Identifier" && names.has(node.name));
}

function lateInCallback(context: Context, callback: FunctionNode): Array<ESTree.CallExpression> {
  return settersIn(context, callback).filter(
    (call) =>
      (setterOf(context, call.callee)?.kind === "state" || namesParameter(callback, call)) &&
      !isUpdate(call.arguments[0]) &&
      !isGuardedAfter(context, call, callback, callback.range[0]),
  );
}

function isLateAfterAwait(context: Context, call: ESTree.CallExpression): boolean {
  const setter = setterOf(context, call.callee);
  const owner = functionAround(call);
  const { type } = call.parent;

  if (setter === null || owner === null || isUpdate(call.arguments[0])) return false;

  if (type !== "ExpressionStatement" && type !== "ArrowFunctionExpression") return false;

  if (setter.kind === "given" && !carriesRead(context, call)) return false;

  const reads = bodyNodes(owner).flatMap((node) => {
    if (node.type !== "AwaitExpression" || !isAwaitedBy(node, call)) return [];

    const read = requestIn(context, node.argument, "read");

    return read === null ? [] : [{ node, read }];
  });
  const last = reads.at(-1);

  if (last === undefined) return false;

  if (!isInCatch(call) && endsWhenReplaced(context, last.read)) return false;

  const after = Math.min(last.node.range[1], call.range[0]);

  return !isGuardedAfter(context, call, owner, after) && !callersGuard(context, call, owner);
}

export const lateAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to store the answer of a read, or its failure, in state without a check that the read is still the newest one: an older answer can arrive after a newer one and replace it.",
    },
    messages: {
      late: "This stores the answer of a read, or its failure, and nothing asks whether a newer read or change has replaced it. Take a signal from useTicket (web/src/base/use-ticket.ts) or the effect's own AbortController, give it to the read, and return when it has aborted before you store anything.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const { callee } = call;

        if (callee.type === "MemberExpression" && SETTLERS.has(calledName(call) ?? "")) {
          if (requestIn(context, callee.object, "read") === null) return;

          for (const callback of call.arguments) {
            const late = isFunction(callback)
              ? lateInCallback(context, callback)
              : [callback].filter((each) => setterOf(context, each) !== null);

            for (const node of late) context.report({ node, messageId: "late" });
          }
        } else if (isLateAfterAwait(context, call)) {
          context.report({ node: call, messageId: "late" });
        }
      },
    };
  },
});
