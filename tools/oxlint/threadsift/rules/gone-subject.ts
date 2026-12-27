import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { functionAround, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const GONE = 404;

const GONE_NAME = /^(?:NOT_FOUND|GONE)\b/u;

function isDelete(method: Node): boolean {
  if (method.type === "Literal") return method.value === "DELETE";

  return (
    method.type === "CallExpression" &&
    method.callee.type === "Identifier" &&
    method.callee.name === "del"
  );
}

function namesOneThing(path: Node, atEnd: boolean): boolean {
  if (path.type !== "TemplateLiteral") return false;

  const before = path.quasis.slice(0, -1).map(({ value }) => value.raw.endsWith("/"));

  return atEnd
    ? path.quasis.at(-1)?.value.raw === "" && before.at(-1) === true
    : before.includes(true);
}

function handlesGone(call: ESTree.CallExpression): boolean {
  return [...nodesIn(functionAround(call) ?? call)].some(
    (node) =>
      (node.type === "Literal" && node.value === GONE) ||
      (node.type === "Identifier" && GONE_NAME.test(node.name)),
  );
}

export const goneSubjectRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a request about one thing by its id to have an answer for 404: another tab, an agent or a Restore can delete the thing first.",
    },
    messages: {
      read: 'Another tab, an agent or a Restore can delete this thing before the read, and the 404 then looks like a failure worth a retry. Read it through parsedOrGone (web/src/base/calls.ts) and leave the page when the answer is "gone".',
      removal:
        "This deletion fails when the thing is gone already, although the person has what they asked for. Tolerate 404: { tolerates: [404] }.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [method, path] = call.arguments;

        if (method === undefined || path === undefined) return;

        const removes = isDelete(method);

        if (!removes && (method.type !== "Literal" || method.value !== "GET")) return;

        if (namesOneThing(path, removes) && !handlesGone(call)) {
          context.report({ node: call, messageId: removes ? "removal" : "read" });
        }
      },
    };
  },
});
