import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { bodyOf, childCall, importedCall, unwrapped, valueIn } from "../shared/tool-calls.ts";
import { calledMethod, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const CAPTURING: ReadonlySet<string | null> = new Set([
  "exec",
  "execFile",
  "execFileSync",
  "execSync",
  "spawnSync",
]);
const COLOURED = /^(?:npx|pnpm|oxfmt|oxlint|tsc|vite|vitest|wrangler)\b|node_modules\/\.bin\//u;
const MATCHERS: ReadonlySet<string | null> = new Set([
  "endsWith",
  "exec",
  "includes",
  "match",
  "matchAll",
  "startsWith",
  "test",
]);
const LOOPS: ReadonlySet<string> = new Set(["ForOfStatement", "ForStatement"]);
const UTIL: ReadonlySet<string> = new Set(["node:util"]);
const PRINTS = /^(?:console\.(?:error|warn)|process\.stderr\.write)$/u;

const isZero = (node: Node | undefined): boolean => node?.type === "Literal" && node.value === 0;

function setsResult(body: Node): boolean {
  return someWithin(
    body,
    (inner) =>
      inner.type === "ThrowStatement" ||
      (inner.type === "AssignmentExpression" &&
        propertyOf(inner.left) === "exitCode" &&
        !isZero(inner.right)) ||
      (inner.type === "CallExpression" &&
        calledMethod(inner) === "exit" &&
        !isZero(inner.arguments[0])),
  );
}

function runsColoured(context: Context, call: Call): boolean {
  if (!CAPTURING.has(childCall(context, call))) return false;

  const [command, words] = call.arguments;
  const texts = [command, ...(words?.type === "ArrayExpression" ? words.elements : [])];
  const coloured = texts.some(
    (each) =>
      each !== null &&
      each !== undefined &&
      someWithin(
        each,
        (inner) =>
          inner.type === "Literal" && typeof inner.value === "string" && COLOURED.test(inner.value),
      ),
  );

  return (
    coloured &&
    !call.arguments.some((each) => {
      const environment = valueIn(context, each, "env");

      return (
        environment !== null &&
        (valueIn(context, environment, "NO_COLOR") !== null ||
          valueIn(context, environment, "FORCE_COLOR") !== null)
      );
    })
  );
}

export const toolResultsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a tool to report a failure in its exit code, and to read the output of another tool without its colours.",
    },
    messages: {
      silent:
        "The tool prints this failure and still exits with 0, so its caller takes it for a success. Set process.exitCode = 1, or throw.",
      coloured:
        "This output is searched with a pattern, and FORCE_COLOR puts colour codes between its words. Pass it through stripVTControlCharacters (node:util) first.",
    },
  },
  createOnce(context) {
    const prints = (node: Node): boolean =>
      someWithin(
        node,
        (inner) =>
          inner.type === "CallExpression" && PRINTS.test(context.sourceCode.getText(inner.callee)),
      );
    const checkTries = (statements: ReadonlyArray<Node>, always: boolean): void => {
      for (const statement of statements) {
        if (
          statement.type === "TryStatement" &&
          statement.handler !== null &&
          (always || prints(statement.handler)) &&
          !setsResult(statement.handler)
        ) {
          context.report({ node: statement.handler, messageId: "silent" });
        }
      }
    };
    const checkRun = (start: Node): void => {
      const run = unwrapped(start.type === "UnaryExpression" ? start.argument : start);

      if (run.type !== "CallExpression") return;

      const handler =
        calledMethod(run) === "catch"
          ? run.arguments[0]
          : calledMethod(run) === "then"
            ? run.arguments[1]
            : undefined;
      const answer = handler === undefined ? null : bodyOf(context, handler);

      if (answer !== null && !setsResult(answer)) {
        context.report({ node: answer, messageId: "silent" });
      }

      if (run.callee.type === "MemberExpression") checkRun(run.callee.object);

      const body = bodyOf(context, run.callee);

      if (
        body !== null &&
        "body" in body &&
        body.body !== null &&
        "type" in body.body &&
        body.body.type === "BlockStatement"
      ) {
        checkTries(body.body.body, false);
      }
    };

    return {
      Program(program) {
        checkTries(program.body, true);

        for (const statement of program.body) {
          if (statement.type === "ExpressionStatement") checkRun(statement.expression);

          const judges =
            statement.type === "IfStatement"
              ? prints(statement.consequent)
              : LOOPS.has(statement.type) && prints(statement);

          if (judges && !setsResult(program)) {
            context.report({ node: statement, messageId: "silent" });
          }
        }
      },
      CallExpression(call) {
        const { ast } = context.sourceCode;

        if (
          runsColoured(context, call) &&
          !someWithin(
            ast,
            (inner) =>
              inner.type === "CallExpression" &&
              importedCall(context, inner, UTIL) === "stripVTControlCharacters",
          ) &&
          someWithin(ast, (inner) => MATCHERS.has(calledMethod(inner)))
        ) {
          context.report({ node: call, messageId: "coloured" });
        }
      },
    };
  },
});
