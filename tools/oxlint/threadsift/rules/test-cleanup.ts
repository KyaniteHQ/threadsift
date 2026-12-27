import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  isFunction,
  isWithin,
  methodOf,
  receiverOf,
  siblingsOf,
  statementOf,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const OPENS = /^(?:start|launch|listen|listening|serve|silent)(?:[A-Z]\w*)?$/u;

const HOLDS_RESOURCE =
  /\bnew DatabaseSync\(|\b(?:createServer|serve|startNode|launch|newContext|spawn|spawnSync|execFileSync)\(/u;

const ENDS = new Set(["close", "stop", "dispose", "disconnect"]);

const LISTENS = new Set(["on", "once", "addListener", "prependListener"]);

const UNLISTENS = /\bprocess\.(?:off|removeListener|removeAllListeners)\(/u;

const REMOVES = /\.(?:delete|close|stop|dispose)\(/u;

const SERVERS = new Set(["serve", "createServer"]);

function opened(node: Node | null): boolean {
  return node !== null && OPENS.test(calledName(unwrapped(node)) ?? "");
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
        "Refuse a test resource that stays open when a step fails: an Instance, server, screen or process listener whose cleanup only runs on success.",
    },
    messages: {
      handedOut:
        "When a later step of this function throws, nobody holds {{name}} and nothing closes it. Declare an AsyncDisposableStack with await using, register the close with defer, and move() it to the caller.",
      onlyOnSuccess:
        "A failing step before this line leaves it open. Close it with await using, in a finally block or in onTestFinished.",
      listener:
        "This process listener stays for every later test file of the worker. Remove it with process.off in a finally block or in onTestFinished.",
      server:
        "close() returns before the server has closed. Pass a callback and await a promise that it resolves.",
      firstFailure:
        "The first failure ends this cleanup while the other removals still run. Use Promise.allSettled and throw what was rejected afterwards.",
    },
  },
  createOnce(context) {
    const awaits: Array<Node> = [];
    const declared: Array<ESTree.VariableDeclarator> = [];

    function awaitsIn(steps: ReadonlyArray<Node>, around: Node | null): boolean {
      return awaits.some(
        (awaited) =>
          functionAround(awaited) === around && steps.some((step) => isWithin(awaited, step)),
      );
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
          if (
            between.length > 0 &&
            declarator.init !== null &&
            nodeReaches(context, declarator.init, HOLDS_RESOURCE)
          ) {
            context.report({ node: each, messageId: "onlyOnSuccess" });
          }

          return;
        }

        if (each.type === "ReturnStatement") {
          if (opened(declarator.init) && awaitsIn(between, around)) {
            context.report({
              node: declarator,
              messageId: "handedOut",
              data: { name: context.sourceCode.getText(declarator.id) },
            });
          }

          return;
        }

        if (each.type === "TryStatement" || used.some((use) => isHeld(use, each))) return;
      }
    }

    return {
      before() {
        awaits.length = 0;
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

        if (name === null || receiver?.type !== "Identifier") return;

        if (
          LISTENS.has(name) &&
          receiver.name === "process" &&
          !UNLISTENS.test(context.sourceCode.text)
        ) {
          context.report({ node, messageId: "listener" });
        }

        if (
          name === "close" &&
          node.arguments.length === 0 &&
          SERVERS.has(calledName(initOf(context, receiver)) ?? "")
        ) {
          context.report({ node, messageId: "server" });
        }

        const [mapped] = node.arguments;

        if (name === "all" && receiver.name === "Promise" && methodOf(mapped) === "map") {
          const each =
            mapped?.type === "CallExpression"
              ? mapped.arguments.find((argument) => isFunction(argument))
              : undefined;

          if (each !== undefined && REMOVES.test(context.sourceCode.getText(each))) {
            context.report({ node, messageId: "firstFailure" });
          }
        }
      },
      "Program:exit"() {
        for (const each of declared) checkDeclared(each);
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

function isPlainStep(use: Node, step: Node): boolean {
  if (step.type !== "ExpressionStatement") return false;

  const call = unwrapped(step.expression);

  return call.type === "CallExpression" && receiverOf(call) === use;
}

function isHeld(use: Node, statement: Node): boolean {
  return ancestorsOf(use).some(
    (each) =>
      isWithin(each, statement) &&
      /^(?:defer|use|adopt|push|onTestFinished|afterEach|afterAll|after)$/u.test(
        calledName(each) ?? "",
      ),
  );
}
