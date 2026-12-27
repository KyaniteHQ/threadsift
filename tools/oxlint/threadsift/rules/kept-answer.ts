import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledName, functionAround, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { carriesRead, setterOf } from "../shared/state-setters.ts";
import { requestIn } from "../shared/web-requests.ts";

const OUTCOMES = new Set(["failed", "loading"]);

const CONSTANT = /^(?:[A-Z][A-Z\d_]*|undefined)$/u;

const FAILED_NAME = /failed/iu;

function isEmptyOutcome(argument: Node | undefined): boolean {
  if (argument?.type === "Identifier") {
    return CONSTANT.test(argument.name) || FAILED_NAME.test(argument.name);
  }

  if (argument?.type === "Literal") return argument.value === null;

  if (argument?.type === "ArrowFunctionExpression") {
    return argument.params.length === 0 && argument.body !== null && isEmptyOutcome(argument.body);
  }

  if (argument?.type === "ConditionalExpression") {
    return [argument.consequent, argument.alternate].some(
      (branch) =>
        isEmptyOutcome(branch) &&
        (branch.type !== "Identifier" || FAILED_NAME.test(branch.name)) &&
        branch.type !== "Literal",
    );
  }

  return (
    argument?.type === "ObjectExpression" &&
    argument.properties.every(({ type }) => type === "Property") &&
    argument.properties.some(
      (property) =>
        property.type === "Property" &&
        property.value.type === "Literal" &&
        typeof property.value.value === "string" &&
        OUTCOMES.has(property.value.value),
    )
  );
}

function storesRead(context: Context, call: ESTree.CallExpression): boolean {
  if (carriesRead(context, call)) return true;

  const callback = functionAround(call);
  const settling = callback?.parent;

  return (
    settling?.type === "CallExpression" &&
    settling.arguments[0] === callback &&
    calledName(settling) === "then" &&
    settling.callee.type === "MemberExpression" &&
    requestIn(context, settling.callee.object, "read") !== null
  );
}

export const keptAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to replace a loaded answer with a bare failed, loading or empty state: a failed reload then wipes content the person is looking at.",
    },
    messages: {
      dropped:
        "This state holds a loaded answer, and this call replaces it with a bare failed, loading or empty state, so a failed reload wipes what the person is reading. Pass a function that keeps ready content and marks it, as use-paged-read.ts does.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        const setters = new Map<string, Array<ESTree.CallExpression>>();

        for (const node of nodesIn(program)) {
          if (
            node.type === "CallExpression" &&
            node.callee.type === "Identifier" &&
            setterOf(context, node.callee) !== null
          ) {
            const { name } = node.callee;

            setters.set(name, [...(setters.get(name) ?? []), node]);
          }
        }

        for (const calls of setters.values()) {
          if (!calls.some((call) => storesRead(context, call))) continue;

          for (const node of calls.filter((call) => isEmptyOutcome(call.arguments[0]))) {
            context.report({ node, messageId: "dropped" });
          }
        }
      },
    };
  },
});
