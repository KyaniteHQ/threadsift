import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  contains,
  functionAround,
  functionsAround,
  isBefore,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { asksThrough, setterOf } from "../shared/state-setters.ts";
import {
  callsGuarded,
  isFloating,
  localFunction,
  requestIn,
  requestOf,
} from "../shared/web-requests.ts";

const SCREEN_CODE = /^(?:use)?[A-Z]/u;

const GUARDS = /^(?:guard|run|start|use(?!Callback|\w*Effect|Memo)[A-Z]\w*)$/u;

const EFFECT = /^use\w*Effect$/u;

const PRESS = /^on[A-Z]/u;

const RUNNING = /^(?:busy|pending|running|sending)$/u;

function awaitsGiven(context: Context, started: FunctionNode): boolean {
  return bodyNodes(started).some(
    (node) =>
      node.type === "AwaitExpression" &&
      [...nodesIn(node.argument)].some(
        (each) =>
          each.type === "CallExpression" &&
          each.callee.type === "Identifier" &&
          definitionOf(context, each.callee)?.type === "Parameter",
      ),
  );
}

function sendsWrite(context: Context, call: ESTree.CallExpression): boolean {
  if (requestOf(context, call) === "write") return true;

  const started = localFunction(context, call.callee);

  return (
    started !== null &&
    (requestIn(context, started, "write") !== null ||
      (started.async && awaitsGiven(context, started)))
  );
}

function isRendered(context: Context, node: Extract<Node, { type: "Identifier" }>): boolean {
  const holder = definitionOf(context, node)?.node;

  return holder?.type === "VariableDeclarator" && holder.id.type === "ArrayPattern";
}

function asksRunning(context: Context, test: Node): boolean {
  return ownNodes(test).some((node) => {
    if (node.type === "CallExpression") return asksThrough(context, node);

    if (memberName(node) === "current") return true;

    return (
      node.type === "Identifier" &&
      !isRendered(context, node) &&
      (RUNNING.test(node.name) || memberName(valueOf(context, node)) === "current")
    );
  });
}

function guardsItself(context: Context, { callee }: ESTree.CallExpression): boolean {
  const local = localFunction(context, callee);

  if (local === null) return callsGuarded(context, callee);

  return bodyNodes(local).some((node) =>
    node.type === "IfStatement"
      ? leaves(node.consequent) && asksRunning(context, node.test)
      : node.type === "CallExpression" && GUARDS.test(calledAs(context, node)),
  );
}

function isPressHandler(owner: FunctionNode): boolean {
  const { parent } = owner;

  return (
    parent?.type === "JSXExpressionContainer" &&
    parent.parent.type === "JSXAttribute" &&
    parent.parent.name.type === "JSXIdentifier" &&
    PRESS.test(parent.parent.name.name)
  );
}

function isUnwatched(call: ESTree.CallExpression): boolean {
  if (isFloating(call)) return true;

  const owner = functionAround(call);

  return (
    owner !== null &&
    isPressHandler(owner) &&
    (call.parent.type === "AwaitExpression" || owner.body === call)
  );
}

function isGuarded(context: Context, owner: FunctionNode, call: Node): boolean {
  const user = owner.parent;

  if (user?.type === "CallExpression" && user.callee !== owner) {
    const name = calledAs(context, user);

    if (GUARDS.test(name) || (EFFECT.test(name) && functionAround(call) === owner)) return true;
  }

  return bodyNodes(owner).some((node) => {
    if (!isBefore(node, call)) return false;

    if (node.type === "CallExpression") return calledAs(context, node) === "take";

    return (
      node.type === "IfStatement" && leaves(node.consequent) && asksRunning(context, node.test)
    );
  });
}

function nameOf(owner: FunctionNode | undefined): string {
  if (owner === undefined) return "";

  if (owner.id !== null) return owner.id.name;

  const holder = owner.parent;

  return holder?.type === "VariableDeclarator" && holder.id.type === "Identifier"
    ? holder.id.name
    : "";
}

function setsBeforeWait(
  context: Context,
  owners: ReadonlyArray<FunctionNode>,
): ReadonlySet<string> {
  const states = owners.flatMap((owner) => {
    const nodes = bodyNodes(owner);
    const wait = nodes.find(({ type }) => type === "AwaitExpression");

    return nodes.flatMap((node) => {
      if (node.type !== "CallExpression" || (wait !== undefined && !isBefore(node, wait))) {
        return [];
      }

      const setter = setterOf(context, node.callee);
      const [value] = node.arguments;
      const ends = value?.type === "Literal" && (value.value === false || value.value === null);

      if (setter?.kind !== "state" || ends || setter.owner.id.type !== "ArrayPattern") return [];

      const [state] = setter.owner.id.elements;

      return state?.type === "Identifier" ? [state.name] : [];
    });
  });

  return new Set(states);
}

function attributeValue({ value }: ESTree.JSXAttribute): Node | null {
  return value?.type === "JSXExpressionContainer" ? value.expression : null;
}

function pressesOf({ attributes }: ESTree.JSXOpeningElement): ReadonlyArray<Node> {
  return attributes.flatMap((each) =>
    each.type === "JSXAttribute" && each.name.type === "JSXIdentifier" && PRESS.test(each.name.name)
      ? (attributeValue(each) ?? [])
      : [],
  );
}

function isDisabledBy({ attributes }: ESTree.JSXOpeningElement, states: ReadonlySet<string>) {
  return attributes.some((each) => {
    if (each.type !== "JSXAttribute" || each.name.name !== "disabled") return false;

    return ownNodes(attributeValue(each) ?? each).some(
      (node) =>
        node.type === "Identifier" &&
        states.has(node.name) &&
        node.parent.type !== "UnaryExpression",
    );
  });
}

function isDisabledMeanwhile(context: Context, start: Node, started: FunctionNode | null): boolean {
  const around = functionsAround(start);
  const component = around.at(-1);
  const owners = [...around.slice(0, -1), ...(started === null ? [] : [started])];
  const states = setsBeforeWait(context, owners);

  if (component === undefined || states.size === 0) return false;

  const starting = [...nodesIn(component)].filter(
    (node): node is ESTree.JSXOpeningElement =>
      node.type === "JSXOpeningElement" &&
      pressesOf(node).some((press) => {
        const handler = localFunction(context, press);

        return contains(press, start) || (handler !== null && owners.includes(handler));
      }),
  );

  return starting.length > 0 && starting.every((element) => isDisabledBy(element, states));
}

function sendsUnguarded(context: Context, handler: FunctionNode): boolean {
  return bodyNodes(handler).some(
    (node) =>
      node.type === "CallExpression" &&
      !isFloating(node) &&
      sendsWrite(context, node) &&
      !guardsItself(context, node) &&
      !isGuarded(context, handler, node),
  );
}

export const singleFlightRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a write that a press starts without waiting for it and without asking whether one is running already: two quick presses then send it twice.",
    },
    messages: {
      many: "Nobody waits for this write and nothing here asks whether it is still running, so two quick presses send it twice; the busy state arrives only with the next render. Start it through guard of useGuard (web/src/base/use-form.ts) or run of useActionFlow.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      JSXAttribute({ name, value }) {
        if (name.type !== "JSXIdentifier" || !PRESS.test(name.name)) return;

        if (value?.type !== "JSXExpressionContainer" || value.expression.type !== "Identifier") {
          return;
        }

        const handler = localFunction(context, value.expression);

        if (
          handler !== null &&
          sendsUnguarded(context, handler) &&
          !isDisabledMeanwhile(context, value.expression, handler)
        ) {
          context.report({ node: value.expression, messageId: "many" });
        }
      },
      CallExpression(call) {
        if (!isUnwatched(call) || !sendsWrite(context, call) || guardsItself(context, call)) return;

        const owners = functionsAround(call);

        if (owners.length < 2 || !SCREEN_CODE.test(nameOf(owners.at(-1)))) return;

        if (
          !owners.some((owner) => isGuarded(context, owner, call)) &&
          !isDisabledMeanwhile(context, call, localFunction(context, call.callee))
        ) {
          context.report({ node: call, messageId: "many" });
        }
      },
    };
  },
});
