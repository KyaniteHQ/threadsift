import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import { functionAround, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const GONE = 404;

const GONE_NAME = /^(?:NOT_FOUND|GONE)\b/u;

function isDelete(context: Context, method: Node): boolean {
  if (method.type === "ObjectExpression") {
    return method.properties.some(
      (property) => property.type === "Property" && isDelete(context, property.value),
    );
  }

  return method.type === "Literal"
    ? method.value === "DELETE"
    : method.type === "CallExpression" && calledAs(context, method) === "del";
}

function piecesOf(context: Context, path: Node): ReadonlyArray<string | null> {
  const source = valueOf(context, path);

  if (source.type === "TemplateLiteral") {
    return source.quasis.flatMap(({ value }, at) =>
      at < source.expressions.length ? [value.raw, null] : [value.raw],
    );
  }

  if (source.type === "BinaryExpression" && source.operator === "+") {
    return [...piecesOf(context, source.left), ...piecesOf(context, source.right)];
  }

  if (source.type === "CallExpression" && calledAs(context, source) === "join") {
    const [mark] = source.arguments;
    const parts = source.callee.type === "MemberExpression" ? source.callee.object : null;

    if (parts?.type === "ArrayExpression" && mark?.type === "Literal") {
      const between = typeof mark.value === "string" ? mark.value : null;

      return parts.elements
        .flatMap((part) => (part === null ? [] : [[between], piecesOf(context, part)]))
        .slice(1)
        .flat();
    }
  }

  return source.type === "Literal" && typeof source.value === "string" ? [source.value] : [null];
}

function namesOneThing(context: Context, path: Node, atEnd: boolean): boolean {
  const pieces = piecesOf(context, path).filter((piece) => piece !== "");
  const ids = pieces.flatMap((piece, at) =>
    piece === null && pieces[at - 1]?.endsWith("/") === true ? [at] : [],
  );

  return atEnd ? ids.includes(pieces.length - 1) : ids.length > 0;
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
        const [given, path] = call.arguments;

        if (given === undefined || path === undefined) return;

        const method = valueOf(context, given);
        const removes = isDelete(context, method);

        if (!removes && (method.type !== "Literal" || method.value !== "GET")) return;

        if (namesOneThing(context, path, removes) && !handlesGone(call)) {
          context.report({ node: call, messageId: removes ? "removal" : "read" });
        }
      },
    };
  },
});
