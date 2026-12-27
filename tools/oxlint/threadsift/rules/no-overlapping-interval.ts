import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Body = ESTree.FunctionBody | ESTree.Expression;

interface Found {
  readonly callbacks: Array<{ readonly call: ESTree.CallExpression; readonly body: Body }>;
  readonly named: Map<string, Body>;
  readonly waits: Array<ESTree.Node>;
}

const CONTINUATIONS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

function calledName(callee: ESTree.Node): string | null {
  if (callee.type === "Identifier") return callee.name;

  return callee.type === "MemberExpression" &&
    !callee.computed &&
    (callee.object.type === "ThisExpression" || callee.object.type === "Identifier")
    ? callee.property.name
    : null;
}

function onlyCall(body: Body): ESTree.Node | null {
  if (body.type !== "BlockStatement") {
    return body.type === "UnaryExpression" ? body.argument : body;
  }

  const [statement, ...rest] = body.body;

  return statement?.type === "ExpressionStatement" && rest.length === 0
    ? onlyCall(statement.expression)
    : null;
}

function returnsEarly(body: Body): boolean {
  if (body.type !== "BlockStatement") return false;

  return body.body.some(
    (statement) =>
      statement.type === "IfStatement" &&
      (statement.consequent.type === "ReturnStatement" ||
        (statement.consequent.type === "BlockStatement" &&
          statement.consequent.body.at(-1)?.type === "ReturnStatement")),
  );
}

export const noOverlappingIntervalRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a setInterval callback that starts asynchronous work while the run before it can still be working.",
    },
    messages: {
      overlaps:
        "This interval starts its work again while the last run may still be working. Let the callback call one function that returns at once while a run is in progress, and clear that mark when the run ends.",
    },
  },
  createOnce(context) {
    const found: Found = { callbacks: [], named: new Map(), waits: [] };

    return {
      before() {
        found.callbacks.length = 0;
        found.named.clear();
        found.waits.length = 0;
      },
      AwaitExpression(node) {
        found.waits.push(node);
      },
      MethodDefinition({ key, value }) {
        if (key.type === "Identifier" && value.body !== null) found.named.set(key.name, value.body);
      },
      FunctionDeclaration({ id, body }) {
        if (id !== null && body !== null) found.named.set(id.name, body);
      },
      VariableDeclarator({ id, init }) {
        if (id.type === "Identifier" && init?.type === "ArrowFunctionExpression") {
          found.named.set(id.name, init.body);
        }
      },
      CallExpression(call) {
        const name = calledName(call.callee);
        const [callback] = call.arguments;

        if (name === "setInterval" && callback?.type === "ArrowFunctionExpression") {
          found.callbacks.push({ call, body: callback.body });
        }

        if (
          call.callee.type === "MemberExpression" &&
          call.callee.property.type === "Identifier" &&
          CONTINUATIONS.has(call.callee.property.name)
        ) {
          found.waits.push(call);
        }
      },
      "Program:exit"() {
        for (const { call, body } of found.callbacks) {
          const only = onlyCall(body);
          const name = only?.type === "CallExpression" ? calledName(only.callee) : null;
          const work = [body, found.named.get(name ?? "") ?? body];
          const waits = work.some((each) =>
            found.waits.some(
              ({ range: [start, end] }) => start >= each.range[0] && end <= each.range[1],
            ),
          );

          if (waits && !work.some((each) => returnsEarly(each))) {
            context.report({ node: call, messageId: "overlaps" });
          }
        }
      },
    };
  },
});
