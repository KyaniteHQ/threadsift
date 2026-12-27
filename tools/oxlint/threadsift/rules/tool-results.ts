import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedCall } from "../shared/tool-calls.ts";
import { calledMethod, propertyOf, someWithin } from "../shared/tree.ts";

const CHILD_PROCESS: ReadonlySet<string> = new Set(["node:child_process"]);
const CAPTURING: ReadonlySet<string | null> = new Set(["execFileSync", "spawnSync"]);
const COLOURED: ReadonlySet<string> = new Set(["npx", "pnpm"]);
const MATCHERS: ReadonlySet<string | null> = new Set(["exec", "match", "matchAll", "test"]);
const PLAIN = /\b(?:NO_COLOR|stripVTControlCharacters)\b/u;

function setsResult(clause: ESTree.CatchClause): boolean {
  return someWithin(
    clause.body,
    (inner) =>
      inner.type === "ThrowStatement" ||
      propertyOf(inner) === "exitCode" ||
      calledMethod(inner) === "exit",
  );
}

function runsColoured(context: Context, call: ESTree.CallExpression): boolean {
  const [command] = call.arguments;

  return (
    CAPTURING.has(importedCall(context, call, CHILD_PROCESS)) &&
    command?.type === "Literal" &&
    typeof command.value === "string" &&
    COLOURED.has(command.value) &&
    someWithin(call, (inner) => inner.type === "Identifier" && inner.name === "encoding")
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
    return {
      TryStatement({ handler, parent }) {
        if (parent.type === "Program" && handler !== null && !setsResult(handler)) {
          context.report({ node: handler, messageId: "silent" });
        }
      },
      CallExpression(call) {
        const { ast, text } = context.sourceCode;

        if (
          runsColoured(context, call) &&
          !PLAIN.test(text) &&
          someWithin(ast, (inner) => MATCHERS.has(calledMethod(inner)))
        ) {
          context.report({ node: call, messageId: "coloured" });
        }
      },
    };
  },
});
