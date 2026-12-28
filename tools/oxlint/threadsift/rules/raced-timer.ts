import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { originalName } from "../shared/bindings.ts";
import { isFunction } from "../shared/jsx.ts";
import {
  bare,
  entriesOf,
  functionNamed,
  isReference,
  memberName,
  valueOf,
} from "../shared/values.ts";

const SIGNAL_POSITION = 2;
const RACES = new Set(["any", "race"]);
const CHAINED = new Set(["catch", "finally", "then"]);

function isRace(callee: ESTree.Node): boolean {
  return (
    callee.type === "MemberExpression" &&
    isReference(callee.object) &&
    callee.object.name === "Promise" &&
    RACES.has(memberName(callee) ?? "")
  );
}

function isTimer(context: Context, callee: ESTree.Node): boolean {
  if (isReference(callee)) return originalName(context, callee) === "setTimeout";

  return callee.type === "MemberExpression" && memberName(callee) === "setTimeout";
}

function hasSignal(context: Context, options: ESTree.Node | undefined): boolean {
  if (options === undefined) return false;

  const at = valueOf(context, options);

  if (at.type !== "ObjectExpression") return true;

  const signal = entriesOf(at).get("signal");

  if (signal !== undefined) return !(isReference(signal) && signal.name === "undefined");

  return at.properties.some(
    (property) => property.type === "SpreadElement" && hasSignal(context, property.argument),
  );
}

function onlyResultOf(fn: ESTree.Node | null): ESTree.Node | null {
  if (fn === null || !isFunction(fn) || fn.body === null) return null;
  if (fn.body.type !== "BlockStatement") return fn.body;

  const [only, ...more] = fn.body.body;

  if (only === undefined || more.length > 0) return null;
  if (only.type === "ExpressionStatement") return only.expression;

  return only.type === "ReturnStatement" ? only.argument : null;
}

function isKeptTimer(context: Context, node: ESTree.Node, inHelper = false): boolean {
  const at = valueOf(context, node);

  if (at.type === "NewExpression") {
    const [executor] = at.arguments;
    const started = executor === undefined ? null : onlyResultOf(bare(executor));

    return started?.type === "CallExpression" && isTimer(context, started.callee);
  }

  if (at.type !== "CallExpression") return false;

  if (at.callee.type === "MemberExpression" && CHAINED.has(memberName(at.callee) ?? "")) {
    return isKeptTimer(context, at.callee.object, inHelper);
  }

  if (isTimer(context, at.callee)) return !hasSignal(context, at.arguments[SIGNAL_POSITION]);

  const result = inHelper ? null : onlyResultOf(functionNamed(context, at.callee));

  return result !== null && isKeptTimer(context, result, true);
}

export const racedTimerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an abort signal on a timer that takes part in Promise.race, because the timer that loses the race stays pending.",
    },
    messages: {
      pending:
        "When the other side wins this race, the timer stays pending and keeps the process alive. Give setTimeout a signal as its third argument and abort it when the race ends.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [contenders] = node.arguments;

        if (!isRace(node.callee) || contenders === undefined) return;

        const raced = valueOf(context, contenders);

        if (raced.type !== "ArrayExpression") return;

        for (const element of raced.elements) {
          if (element !== null && isKeptTimer(context, element)) {
            context.report({ node: element, messageId: "pending" });
          }
        }
      },
    };
  },
});
