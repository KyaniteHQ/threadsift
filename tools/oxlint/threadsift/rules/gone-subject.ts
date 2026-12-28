import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import { memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const GONE = 404;

const GONE_NAME = /^(?:NOT_FOUND|GONE)\b/u;

const PATH_BUILDER = /ApiPath$/u;

const MAX_DEPTH = 3;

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

function isRead(method: Node): boolean {
  return method.type === "Literal" && method.value === "GET";
}

function returnedBy(context: Context, { callee }: ESTree.CallExpression): Node | null {
  if (callee.type !== "Identifier") return null;

  const defined = definitionOf(context, callee)?.node;
  const made = defined?.type === "FunctionDeclaration" ? defined : valueOf(context, callee);

  if (made.type !== "ArrowFunctionExpression" && made.type !== "FunctionDeclaration") return null;

  if (made.body === null || made.body.type !== "BlockStatement") return made.body;

  const [only, ...more] = made.body.body;

  return more.length === 0 && only?.type === "ReturnStatement" ? only.argument : null;
}

function builtPieces(
  context: Context,
  call: ESTree.CallExpression,
  depth: number,
): ReadonlyArray<string | null> {
  const name = calledAs(context, call);
  const [first] = call.arguments;

  if (name === "withCursor" && first !== undefined) return piecesOf(context, first, depth);

  const returned = depth < MAX_DEPTH ? returnedBy(context, call) : null;

  if (returned !== null) return piecesOf(context, returned, depth + 1);

  return PATH_BUILDER.test(name) && first !== undefined ? ["/", null] : [null];
}

function piecesOf(context: Context, path: Node, depth = 0): ReadonlyArray<string | null> {
  const source = valueOf(context, path);

  if (source.type === "TemplateLiteral") {
    return source.quasis.flatMap(({ value }, at) => {
      const filled = source.expressions[at];

      return filled === undefined ? [value.raw] : [value.raw, ...piecesOf(context, filled, depth)];
    });
  }

  if (source.type === "BinaryExpression" && source.operator === "+") {
    return [...piecesOf(context, source.left, depth), ...piecesOf(context, source.right, depth)];
  }

  if (source.type === "CallExpression" && calledAs(context, source) === "join") {
    const [mark] = source.arguments;
    const parts = source.callee.type === "MemberExpression" ? source.callee.object : null;

    if (parts?.type === "ArrayExpression" && mark?.type === "Literal") {
      const between = typeof mark.value === "string" ? mark.value : null;

      return parts.elements
        .flatMap((part) => (part === null ? [] : [[between], piecesOf(context, part, depth)]))
        .slice(1)
        .flat();
    }
  }

  if (source.type === "CallExpression") return builtPieces(context, source, depth);

  return source.type === "Literal" && typeof source.value === "string" ? [source.value] : [null];
}

function namesOneThing(context: Context, path: Node): boolean {
  const pieces = piecesOf(context, path).filter((piece) => piece !== "");

  return pieces.some((piece, at) => piece === null && pieces[at - 1]?.endsWith("/") === true);
}

function namesGone(context: Context, node: Node, depth = 0): boolean {
  return [...nodesIn(node)].some((each) => {
    if (each.type === "Literal") return each.value === GONE;
    if (each.type !== "Identifier") return false;
    if (GONE_NAME.test(each.name)) return true;

    const value = depth < MAX_DEPTH ? valueOf(context, each) : each;

    return value !== each && namesGone(context, value, depth + 1);
  });
}

function asksStatus(context: Context, read: Node): boolean {
  const member = read.parent;

  return (
    member?.type === "MemberExpression" &&
    member.object === read &&
    memberName(member) === "status" &&
    member.parent !== null &&
    namesGone(context, member.parent)
  );
}

function handlesGone(context: Context, call: ESTree.CallExpression): boolean {
  if (call.arguments.some((argument) => namesGone(context, argument))) return true;

  let answer: Node = call;

  while (answer.parent?.type === "AwaitExpression") answer = answer.parent;

  if (asksStatus(context, answer)) return true;

  const holder = answer.parent;

  if (holder?.type === "MemberExpression" && holder.object === answer) {
    return holder.parent !== null && namesGone(context, holder.parent);
  }

  return (
    holder?.type === "VariableDeclarator" &&
    context.sourceCode
      .getDeclaredVariables(holder)
      .some(({ references }) =>
        references.some(({ identifier }) => asksStatus(context, identifier)),
      )
  );
}

export const goneSubjectRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a read or a deletion of one thing by its id to accept 404: another tab, an agent, a Restore or a first try whose answer was lost can have deleted it already.",
    },
    messages: {
      removal:
        "This deletion fails when the thing is gone already, although the person has what they asked for. Tolerate 404: { tolerates: [404] }.",
      read: "This read treats a deleted thing as a failed read, so the screen keeps the old copy and offers to try again. Answer for 404 apart: parsedOrGone or parsedOrNull.",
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

        if (!removes && !isRead(method)) return;

        if (namesOneThing(context, path) && !handlesGone(context, call)) {
          context.report({ node: call, messageId: removes ? "removal" : "read" });
        }
      },
    };
  },
});
