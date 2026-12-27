import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, functionAround, names, nodesIn, variableOf } from "../shared/react-code.ts";

const MARKS = /^(?:clear|fail|focus|ref|set)$/u;
const SHOWN_ONCE = /reveal|secret|issued/iu;
const MESSAGES = /failure|error|outcome|notice|problem|timer|timeout|interval/iu;

function calledIn(statement: Node) {
  return statement.type === "ExpressionStatement" && statement.expression.type === "CallExpression"
    ? statement.expression
    : null;
}

function clearsField(statement: Node): boolean {
  const call = calledIn(statement);

  if (call === null || call.arguments.length > 0) return false;

  const name = calleeName(call) ?? "";
  const holder =
    call.callee.type === "MemberExpression" && call.callee.object.type === "Identifier"
      ? call.callee.object.name
      : "";

  return (
    /^(?:clear|forget)(?:[A-Z]|$)/u.test(name) && !MESSAGES.test(name) && !MESSAGES.test(holder)
  );
}

function resetsState(statement: Node): boolean {
  const call = calledIn(statement);
  const [value] = call?.arguments ?? [];

  if (call === null || value?.type !== "Literal") return false;

  const name = calleeName(call) ?? "";

  return (
    /^set[A-Z]/u.test(name) && !MESSAGES.test(name) && (value.value === null || value.value === "")
  );
}

function answerOf(statement: Node): string | null {
  const [declared] = statement.type === "VariableDeclaration" ? statement.declarations : [];

  return declared?.init?.type === "AwaitExpression" && declared.id.type === "Identifier"
    ? declared.id.name
    : null;
}

function untilRead(
  context: Context,
  rest: ReadonlyArray<Node>,
  answer: string,
): ReadonlyArray<Node> {
  const read = rest.findIndex((statement) => names(context, statement, answer));

  return rest.slice(0, Math.max(read, 0));
}

function holderOf(statement: Node): string | null {
  const call = calledIn(statement);

  return call?.callee.type === "MemberExpression" && call.callee.object.type === "Identifier"
    ? call.callee.object.name
    : null;
}

function partsBeside(context: Context, statement: Node): ReadonlyArray<string> | null {
  const { callee } = calledIn(statement) ?? {};

  if (callee?.type !== "Identifier") return null;

  const held = variableOf(context, callee)?.defs[0]?.node;

  if (held?.type !== "VariableDeclarator" || held.id.type !== "ObjectPattern") return null;

  return [
    ...(held.init?.type === "Identifier" ? [held.init.name] : []),
    ...held.id.properties.flatMap((property) =>
      property.type === "Property" && property.value.type === "Identifier"
        ? [property.value.name]
        : [],
    ),
  ].filter((name) => !MARKS.test(name));
}

function carries(context: Context, run: Node, statement: Node): boolean {
  const holder = holderOf(statement);
  const parts = holder === null ? partsBeside(context, statement) : [holder];

  return (
    parts === null ||
    nodesIn(context, run).some((node) => {
      if (node.type !== "Identifier" || !parts.includes(node.name)) return false;

      const { parent } = node;

      return !(
        parent?.type === "MemberExpression" &&
        parent.object === node &&
        parent.property.type === "Identifier" &&
        MARKS.test(parent.property.name)
      );
    })
  );
}

function awaits(context: Context, statement: Node): boolean {
  return nodesIn(context, statement, { nested: false }).some(
    ({ type }) => type === "AwaitExpression",
  );
}

function fills(context: Context, rest: ReadonlyArray<Node>, set: string): boolean {
  const answered = rest.findIndex((each) => awaits(context, each));

  return (
    answered >= 0 &&
    rest
      .slice(answered)
      .some((each) =>
        nodesIn(context, each).some(
          (inner) =>
            inner.type === "CallExpression" &&
            calleeName(inner) === set &&
            inner.arguments[0]?.type !== "Literal",
        ),
      )
  );
}

function setterOf(statement: Node): string | null {
  return resetsState(statement) ? calleeName(calledIn(statement) ?? statement) : null;
}

export const answerBeforeChangeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to clear what the owner typed before the answer about it is read.",
    },
    messages: {
      unread:
        "This clears state before {{answer}} is read, so a refusal, a conflict or a lost answer also throws away what the owner typed. Read the answer first and clear only after a success.",
      notCarried:
        "The request before this did not send the field that is cleared here, so what the owner typed for another action is lost. Clear a field only where its own value was sent.",
      replaced:
        "This value is shown only once, and this throws it away before the owner has kept it. Let only its own Close clear it, and refuse another start while it is shown.",
      unsent:
        "This clears the field before the request that carries it has been answered, so a lost answer loses what the owner typed. Clear it after the success.",
    },
  },
  createOnce(context) {
    return {
      BlockStatement(block) {
        const { body } = block;
        const run = functionAround(block);
        for (const [at, statement] of body.entries()) {
          const rest = body.slice(at + 1);
          const answer = answerOf(statement);
          const early = answer === null ? [] : untilRead(context, rest, answer);
          for (const each of early.filter((next) => clearsField(next) || resetsState(next))) {
            context.report({ node: each, messageId: "unread", data: { answer: answer ?? "" } });
          }
          if (run?.async !== true) continue;

          const setter = setterOf(statement);

          if (clearsField(statement) && rest.some((each) => awaits(context, each))) {
            context.report({ node: statement, messageId: "unsent" });
          } else if (
            clearsField(statement) &&
            body.slice(0, at).some((each) => awaits(context, each)) &&
            !carries(context, run, statement)
          ) {
            context.report({ node: statement, messageId: "notCarried" });
          }

          if (setter !== null && SHOWN_ONCE.test(setter) && fills(context, rest, setter)) {
            context.report({ node: statement, messageId: "replaced" });
          }
        }
      },
    };
  },
});
