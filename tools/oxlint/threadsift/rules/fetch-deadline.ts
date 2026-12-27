import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import { bodyNodes, functionAround, memberName, nodesIn } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { localFunction } from "../shared/web-requests.ts";

const MAX_DEPTH = 6;

function isTimeout(context: Context, call: ESTree.CallExpression): boolean {
  const callee = valueOf(context, call.callee);

  return (
    callee.type === "MemberExpression" &&
    memberName(callee) === "timeout" &&
    browserName(context, callee.object) === "AbortSignal"
  );
}

function startsDeadline({ callee }: ESTree.CallExpression): boolean {
  if (callee.type !== "MemberExpression" || memberName(callee) !== "start") return false;

  const { object } = callee;
  const name = object.type === "Identifier" ? object.name : (memberName(object) ?? "");

  return /deadline$/iu.test(name);
}

function abortsLater(context: Context, controller: Node): boolean {
  const holder = controller.type === "Identifier" ? definitionOf(context, controller) : null;
  const scope = holder === null ? null : (functionAround(holder.node) ?? context.sourceCode.ast);

  return (
    scope !== null &&
    [...nodesIn(scope)].some(
      (node) =>
        node.type === "CallExpression" &&
        browserName(context, node.callee) === "setTimeout" &&
        node.arguments.some((argument) =>
          [...nodesIn(localFunction(context, argument) ?? argument)].some(
            (each) =>
              each.type === "Identifier" &&
              definitionOf(context, each)?.node === holder?.node &&
              each.parent.type === "MemberExpression" &&
              memberName(each.parent) === "abort",
          ),
        ),
    )
  );
}

function answersOf(owner: FunctionNode): ReadonlyArray<Node> {
  if (owner.body !== null && owner.body.type !== "BlockStatement") return [owner.body];

  return bodyNodes(owner).flatMap((node) =>
    node.type === "ReturnStatement" && node.argument !== null ? [node.argument] : [],
  );
}

function isBounded(context: Context, given: Node, depth = 0): boolean {
  const node = valueOf(context, given);

  if (depth > MAX_DEPTH) return false;

  const bounded = (each: Node): boolean => isBounded(context, each, depth + 1);

  if (node.type === "ConditionalExpression") {
    return bounded(node.consequent) && bounded(node.alternate);
  }

  if (node.type === "LogicalExpression") return bounded(node.left) && bounded(node.right);

  if (node.type === "MemberExpression") {
    return memberName(node) === "signal" && abortsLater(context, node.object);
  }

  if (node.type === "ArrayExpression") {
    return node.elements.some((each) => each !== null && bounded(each));
  }

  if (node.type === "Identifier") {
    const declared = definitionOf(context, node)?.node;

    return (
      declared?.type === "VariableDeclarator" &&
      declared.id.type === "ObjectPattern" &&
      declared.init !== null &&
      abortsLater(context, declared.init)
    );
  }

  if (node.type !== "CallExpression") return false;

  if (isTimeout(context, node) || startsDeadline(node)) return true;

  if (node.arguments.some((each) => bounded(each))) return true;

  const called = localFunction(context, node.callee);

  return called !== null && answersOf(called).some((answer) => bounded(answer));
}

function namesSignal({ key }: Readonly<{ key: Node }>): boolean {
  return (
    (key.type === "Identifier" && key.name === "signal") ||
    (key.type === "Literal" && key.value === "signal")
  );
}

function hasDeadline(context: Context, init: Node): boolean {
  const options = valueOf(context, init);

  if (options.type === "ConditionalExpression") {
    return hasDeadline(context, options.consequent) || hasDeadline(context, options.alternate);
  }

  if (options.type !== "ObjectExpression") return false;

  let bounded = false;

  for (const property of options.properties) {
    if (property.type === "SpreadElement") {
      const spread = valueOf(context, property.argument);
      const isKnown =
        spread.type === "ObjectExpression" &&
        spread.properties.every((each) => each.type === "Property" && !namesSignal(each));

      if (!isKnown) bounded = hasDeadline(context, spread);
    } else if (namesSignal(property)) {
      bounded = isBounded(context, property.value);
    }
  }

  return bounded;
}

export const fetchDeadlineRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a time limit on every fetch of the web app and the Extension: a request that never answers leaves the screen waiting for good.",
    },
    messages: {
      unbounded:
        "This request has no time limit of its own, so a server that never answers leaves the screen waiting for good. Give fetch a signal that is built from AbortSignal.timeout, joined with the caller's signal through within (src/core/contract/deadline.ts).",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (browserName(context, call.callee) !== "fetch") return;

        const [, init] = call.arguments;

        if (init === undefined || !hasDeadline(context, init)) {
          context.report({ node: call, messageId: "unbounded" });
        }
      },
    };
  },
});
