import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  importedName,
  isFunction,
  isWithin,
  methodOf,
  nameOf,
  namedBy,
  receiverOf,
  siblingsOf,
  statementOf,
  unwrapped,
  valuesOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const OPENS = /^(?:start|launch|listen|listening|serve|silent)(?:[A-Z]\w*)?$/u;

const HOLDS_RESOURCE =
  /\bnew DatabaseSync\(|\b(?:createServer|serve|startNode|launch|newContext|spawn|spawnSync|execFileSync)\(/u;

const ENDS = new Set(["close", "stop", "dispose", "disconnect"]);

const LISTENS = new Set(["on", "once", "addListener", "prependListener"]);

const UNLISTENS = new Set(["off", "removeListener", "removeAllListeners"]);

const REMOVES = /\.(?:delete|close|stop|dispose)\(/u;

const CLEANS_UP = /^(?:defer|adopt|onTestFinished|afterEach|afterAll|after)$/u;

const HOLDS = /^(?:defer|use|adopt|push|onTestFinished|afterEach|afterAll|after)$/u;

const SERVERS = new Set(["serve", "createServer", "createSecureServer"]);

const SERVER_NAME = /(?:^|\.)(?:\w*S|s)erver$/u;

const SERVER_TYPE = /:\s*(?:\w+\.)?(?:\w*Server|ServerType)\b/u;

const CLOSE_EVENT = /["']close["']/u;

const HANDED_OVER = /\bimport\(/u;

const CHAINS = new Set(["then", "catch", "finally"]);

const CLOSER_NAME = /^(?:close|stop|dispose|remove|clean|tear|end|asyncDispose)/iu;

const WAITS_FOR_EVENT = /\bwaitFor\w*\(/u;

function opened(node: Node | null): boolean {
  return node !== null && OPENS.test(calledName(unwrapped(node)) ?? "");
}

function isDatabase(node: Node | null): boolean {
  return (
    node?.type === "NewExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "DatabaseSync"
  );
}

function usesAfter(context: Context, declarator: ESTree.VariableDeclarator): Array<Node> {
  return (variableOf(context, declarator.id)?.references ?? [])
    .map(({ identifier }) => identifier)
    .filter((identifier) => identifier !== declarator.id);
}

export const testCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a test resource that stays open when a step fails, an Instance, server, screen or process listener whose cleanup only runs on success, and a cleanup that nobody waits for.",
    },
    messages: {
      handedOut:
        "When a later step of this function throws, nobody holds {{name}} and nothing closes it. Declare an AsyncDisposableStack with await using, register the close with defer, and move() it to the caller.",
      onlyOnSuccess:
        "A failing step before this line leaves it open. Close it with await using, in a finally block or in onTestFinished.",
      listener:
        "This process listener stays for every later test file of the worker. Remove it with process.off in a finally block or in onTestFinished.",
      ignored:
        "Nobody waits for this close, so the next step or test file starts while it still runs, and its failure is lost. Await or return it. For a node:http server, await a promise that its close callback resolves.",
      firstFailure:
        "The first failure ends this cleanup while the other removals still run. Use Promise.allSettled and throw what was rejected afterwards.",
    },
  },
  createOnce(context) {
    const awaits: Array<Node> = [];
    const listens: Array<ESTree.CallExpression> = [];
    const unlistens: Array<ESTree.CallExpression> = [];
    const declared: Array<ESTree.VariableDeclarator> = [];

    function awaitsIn(steps: ReadonlyArray<Node>, around: Node | null): boolean {
      return awaits.some(
        (awaited) =>
          functionAround(awaited) === around && steps.some((step) => isWithin(awaited, step)),
      );
    }

    function holdsResource({ init }: ESTree.VariableDeclarator): boolean {
      return init !== null && nodeReaches(context, init, HOLDS_RESOURCE);
    }

    function checkDeclared(declarator: ESTree.VariableDeclarator): void {
      const statement = statementOf(declarator);

      if (statement.type !== "VariableDeclaration" || statement.kind !== "const") return;

      const { list, at } = siblingsOf(statement);
      const later = list.slice(at + 1);
      const around = functionAround(declarator);
      const uses = usesAfter(context, declarator);

      for (const [step, each] of later.entries()) {
        const used = uses.filter((use) => isWithin(use, each));
        const between = later.slice(0, step);

        if (used.length === 0) continue;

        if (used.some((use) => isEnd(use) && isPlainStep(use, each))) {
          if (between.length > 0 && holdsResource(declarator)) {
            context.report({ node: each, messageId: "onlyOnSuccess" });
          }

          return;
        }

        if (each.type === "ReturnStatement") {
          const isAtRisk =
            (opened(declarator.init) && awaitsIn(between, around)) ||
            (isDatabase(declarator.init) &&
              between.some(({ type }) => type === "ExpressionStatement"));

          if (isAtRisk) {
            context.report({
              node: declarator,
              messageId: "handedOut",
              data: { name: context.sourceCode.getText(declarator.id) },
            });
          }

          return;
        }

        if (used.some((use) => isHeld(use, each))) return;

        if (each.type === "TryStatement") {
          if (closesOnFailure(each, used)) return;

          const early = used.find(
            (use) => isWithin(use, each.block) && isPlainStep(use, statementOf(use)) && isEnd(use),
          );

          if (early !== undefined && holdsResource(declarator)) {
            context.report({ node: statementOf(early), messageId: "onlyOnSuccess" });

            return;
          }
        }
      }
    }

    return {
      before() {
        awaits.length = 0;
        listens.length = 0;
        unlistens.length = 0;
        declared.length = 0;
      },
      AwaitExpression(node) {
        awaits.push(node);
      },
      VariableDeclarator(node) {
        if (node.init !== null && node.id.type === "Identifier") declared.push(node);
      },
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (ENDS.has(name ?? "") && isIgnored(context, node)) {
          context.report({ node, messageId: "ignored" });
        }

        if (name === null || receiver?.type !== "Identifier") return;

        if (receiver.name === "process") {
          if (LISTENS.has(name)) listens.push(node);

          if (UNLISTENS.has(name) && runsOnFailure(node)) unlistens.push(node);
        }

        if (name === "all" && receiver.name === "Promise") {
          const removals = context.sourceCode.getText(node);
          const isRemoval = REMOVES.test(removals) && !WAITS_FOR_EVENT.test(removals);

          if (isRemoval || cleansUp(node)) context.report({ node, messageId: "firstFailure" });
        }
      },
      "Program:exit"() {
        for (const each of declared) checkDeclared(each);

        for (const node of listens) {
          if (!unlistens.some((removal) => removes(context, removal, node))) {
            context.report({ node, messageId: "listener" });
          }
        }
      },
    };
  },
});

function isEnd(use: Node): boolean {
  const { parent } = use;

  return (
    parent?.type === "MemberExpression" &&
    parent.property.type === "Identifier" &&
    ENDS.has(parent.property.name) &&
    parent.parent.type === "CallExpression"
  );
}

function isServer(context: Context, node: Node): boolean {
  const values = valuesOf(context, node);

  if (values.length === 0 && SERVER_NAME.test(context.sourceCode.getText(node))) return true;

  const [declared] = variableOf(context, node)?.identifiers ?? [];

  if (declared !== undefined && SERVER_TYPE.test(context.sourceCode.getText(declared))) return true;

  return values.some(
    (value) =>
      value.type === "CallExpression" &&
      SERVERS.has(importedName(context, value.callee) ?? calledName(value) ?? ""),
  );
}

function isIgnored(context: Context, node: ESTree.CallExpression): boolean {
  const receiver = receiverOf(node);

  if (receiver === null) return false;

  if (methodOf(node) === "close" && node.arguments.length === 0 && isServer(context, receiver)) {
    const around = functionAround(node);

    return around === null || !CLOSE_EVENT.test(context.sourceCode.getText(around));
  }

  let whole: Node = node;

  while (
    whole.parent?.type === "MemberExpression" &&
    CHAINS.has(methodOf(whole.parent.parent) ?? "")
  ) {
    whole = whole.parent.parent;
  }

  const { parent } = whole;

  if (parent?.type === "UnaryExpression" && parent.operator === "void") return true;

  if (parent?.type !== "ExpressionStatement") return false;

  return (
    whole !== node ||
    valuesOf(context, receiver).some(
      (value) =>
        value.type === "AwaitExpression" && !HANDED_OVER.test(context.sourceCode.getText(value)),
    )
  );
}

function cleansUp(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (each.type === "TryStatement") {
      return each.finalizer !== null && isWithin(node, each.finalizer);
    }

    if (CLEANS_UP.test(calledName(each) ?? "")) return true;

    if (isFunction(each)) return CLOSER_NAME.test(nameOf(namedBy(each)) ?? "");

    if (each.type !== "MethodDefinition" && each.type !== "Property") return false;

    const { key } = each;

    return CLOSER_NAME.test((key.type === "Identifier" ? key.name : nameOf(key)) ?? "");
  });
}

function closesOnFailure(
  { finalizer, handler }: ESTree.TryStatement,
  used: ReadonlyArray<Node>,
): boolean {
  return used.some(
    (use) =>
      (finalizer !== null && isWithin(use, finalizer)) ||
      (handler !== null && isWithin(use, handler) && isEnd(use)),
  );
}

function runsOnFailure(node: Node): boolean {
  return ancestorsOf(node).some(
    (each) =>
      (each.type === "TryStatement" && each.finalizer !== null && isWithin(node, each.finalizer)) ||
      CLEANS_UP.test(calledName(each) ?? "") ||
      each.type === "Property" ||
      each.type === "MethodDefinition",
  );
}

function sameValue(context: Context, left: Node | undefined, right: Node | undefined): boolean {
  if (left === undefined || right === undefined) return false;

  const { sourceCode } = context;

  return (
    sourceCode.getText(left) === sourceCode.getText(right) &&
    variableOf(context, left) === variableOf(context, right)
  );
}

function removes(
  context: Context,
  removal: ESTree.CallExpression,
  listening: ESTree.CallExpression,
): boolean {
  const [event, listener] = removal.arguments;
  const [heard, seen] = listening.arguments;

  return (
    sameValue(context, event, heard) &&
    (methodOf(removal) === "removeAllListeners" || sameValue(context, listener, seen))
  );
}

function isPlainStep(use: Node, step: Node): boolean {
  if (step.type !== "ExpressionStatement") return false;

  const call = unwrapped(step.expression);

  return call.type === "CallExpression" && receiverOf(call) === use;
}

function isHeld(use: Node, statement: Node): boolean {
  return ancestorsOf(use).some(
    (each) => isWithin(each, statement) && HOLDS.test(calledName(each) ?? ""),
  );
}
