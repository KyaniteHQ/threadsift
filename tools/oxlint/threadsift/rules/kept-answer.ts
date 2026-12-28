import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  isFunction,
  nodesIn,
  unwrapped,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { carriesRead, setterOf } from "../shared/state-setters.ts";
import { localFunction, madeByHook, requestIn, requestOf } from "../shared/web-requests.ts";

const OUTCOMES = new Set(["error", "failed", "loading"]);

const CONSTANT = /^(?:[A-Z][A-Z\d_]*|undefined)$/u;

const FAILED_NAME = /failed/iu;

const SETTLERS = new Set(["catch", "then"]);

function saysOutcome(context: Context, given: Node): boolean {
  const node = valueOf(context, given);

  if (node.type === "Identifier") {
    return node.name !== "undefined" && (CONSTANT.test(node.name) || FAILED_NAME.test(node.name));
  }

  if (node.type === "Literal") return typeof node.value === "string" && OUTCOMES.has(node.value);

  return (
    node.type === "ObjectExpression" &&
    node.properties.every(({ type }) => type === "Property") &&
    node.properties.some(
      (property) =>
        property.type === "Property" &&
        property.value.type === "Literal" &&
        typeof property.value.value === "string" &&
        OUTCOMES.has(property.value.value),
    )
  );
}

function holdsNothing(context: Context, given: Node): boolean {
  const node = valueOf(context, given);

  if (node.type === "Literal") return node.value === null;

  if (node.type === "ArrayExpression") return node.elements.length === 0;

  return (
    (node.type === "Identifier" && node.name === "undefined") ||
    saysOutcome(context, unwrapped(node))
  );
}

function plainValue(argument: Node): Node {
  return isFunction(argument) && argument.params.length === 0 && argument.body !== null
    ? argument.body
    : argument;
}

function dropsOnFailure(context: Context, argument: Node | undefined): boolean {
  if (argument === undefined) return false;

  const value = unwrapped(plainValue(argument));

  if (value.type === "ConditionalExpression") {
    return [value.consequent, value.alternate].some((branch) => saysOutcome(context, branch));
  }

  return value.type === "LogicalExpression"
    ? saysOutcome(context, value.right)
    : holdsNothing(context, value);
}

function isAnswered(owner: FunctionNode, call: Node): boolean {
  const user = owner.parent;

  if (user?.type === "CallExpression" && SETTLERS.has(calledName(user) ?? "")) return true;

  return bodyNodes(owner).some((node) => node.type === "AwaitExpression" && isBefore(node, call));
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

function answersRead(context: Context, node: Node): boolean {
  const value = valueOf(context, node);

  return value !== node && requestIn(context, value, "read") !== null;
}

function isUnderFailedRead(context: Context, call: ESTree.CallExpression): boolean {
  let child: Node = call;

  for (let at: Node = call.parent; !isFunction(at) && at.type !== "Program"; at = at.parent) {
    if (at.type === "IfStatement" && at.consequent === child) {
      const tested =
        at.test.type === "BinaryExpression"
          ? [at.test.left, at.test.right]
          : at.test.type === "UnaryExpression"
            ? [at.test.argument]
            : [];

      if (tested.some((side) => answersRead(context, side))) return true;
    }

    child = at;
  }

  return false;
}

function holdsContent(context: Context, calls: ReadonlyArray<ESTree.CallExpression>): boolean {
  return calls.some(
    ({ arguments: [given] }) => given !== undefined && !holdsNothing(context, plainValue(given)),
  );
}

function counts(argument: Node | undefined): boolean {
  if (argument === undefined || !isFunction(argument) || argument.params.length === 0) return false;

  return (
    argument.body?.type === "BinaryExpression" &&
    argument.body.operator === "+" &&
    argument.body.right.type === "Literal"
  );
}

function isGiven(call: ESTree.CallExpression | null, setter: string): boolean {
  return (
    call !== null &&
    call.arguments.some((argument) =>
      [...nodesIn(argument)].some((node) => node.type === "Identifier" && node.name === setter),
    )
  );
}

function readsAgain(
  context: Context,
  owner: FunctionNode,
  reset: ESTree.CallExpression,
  storing: ReadonlySet<Node>,
): boolean {
  const setter = reset.callee.type === "Identifier" ? reset.callee.name : "";

  return bodyNodes(owner).some((node) => {
    if (node.type !== "CallExpression" || !isBefore(reset, node)) return false;

    if (counts(node.arguments[0]) && setterOf(context, node.callee) !== null) return true;

    const started = localFunction(context, node.callee);

    if (started !== null && storing.has(started)) return true;

    return (
      requestOf(context, node) === "read" &&
      (storing.size > 0 ||
        isGiven(node, setter) ||
        isGiven(madeByHook(context, node.callee), setter))
    );
  });
}

function stateOf(context: Context, call: ESTree.CallExpression): Node | null {
  if (call.callee.type !== "Identifier") return null;

  const setter = setterOf(context, call.callee);

  if (setter === null) return null;

  if (setter.kind === "state") return setter.owner;

  const definition = definitionOf(context, call.callee);

  return definition?.name.type === "Identifier" ? definition.name : null;
}

function settersByState(context: Context, program: ESTree.Program) {
  const states = new Map<Node, Array<ESTree.CallExpression>>();

  for (const node of nodesIn(program)) {
    const state = node.type === "CallExpression" ? stateOf(context, node) : null;

    if (state !== null && node.type === "CallExpression") {
      states.set(state, [...(states.get(state) ?? []), node]);
    }
  }

  return states;
}

export const keptAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to replace a loaded answer with a bare failed, loading or empty state, after a failed read or before a new one: the content the person is looking at then disappears.",
    },
    messages: {
      dropped:
        "This state holds a loaded answer, and this call replaces it with a bare failed or empty state, so a failed reload wipes what the person is reading. Pass a function that keeps ready content and marks it, as use-paged-read.ts does.",
      emptied:
        "This empties the state and then reads again, so the content on screen disappears, and stays away when the new read fails. Keep ready content until the new answer is here: pass a function that marks it, as use-paged-read.ts does.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        for (const calls of settersByState(context, program).values()) {
          const stored = calls.filter((call) => storesRead(context, call));
          const storing = new Set(
            stored.flatMap((call) => functionAround(call) ?? []).map((owner): Node => owner),
          );

          for (const node of calls) {
            const [argument] = node.arguments;
            const owner = functionAround(node);

            if (owner === null || argument === undefined) continue;

            if (isAnswered(owner, node)) {
              const held =
                stored.length > 0 ||
                (isUnderFailedRead(context, node) && holdsContent(context, calls));

              if (held && dropsOnFailure(context, argument)) {
                context.report({ node, messageId: "dropped" });
              }
            } else if (
              holdsNothing(context, plainValue(argument)) &&
              readsAgain(context, owner, node, storing)
            ) {
              context.report({ node, messageId: "emptied" });
            }
          }
        }
      },
    };
  },
});
