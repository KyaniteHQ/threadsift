import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { calledMethod, enclosing, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

const MARKS: ReadonlySet<string | null> = new Set(["hash", "search"]);

const EQUALITIES: ReadonlySet<string> = new Set(["===", "!=="]);

const CALLS: ReadonlySet<string> = new Set(["CallExpression"]);

const LOOPS: ReadonlySet<string> = new Set([
  "ForStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

function isEmptyText(node: Node): boolean {
  return node.type === "Literal" && node.value === "";
}

function isMark(node: Node): boolean {
  return MARKS.has(propertyOf(node));
}

function readsFrom(call: ESTree.CallExpression, object: string): boolean {
  const { callee } = call;

  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === object
  );
}

function isZonedTemplate(node: Node | undefined): boolean {
  return node?.type === "TemplateLiteral" && node.quasis.at(-1)?.value.raw.endsWith("Z") === true;
}

function followsIsoSchema(parse: Node): boolean {
  const transform = enclosing(parse, CALLS);

  return (
    transform?.type === "CallExpression" &&
    calledMethod(transform) === "transform" &&
    someWithin(transform.callee, (inner) => propertyOf(inner) === "iso")
  );
}

function stepsToCause(target: Node, value: Node | null): boolean {
  return (
    target.type === "Identifier" &&
    value?.type === "MemberExpression" &&
    propertyOf(value) === "cause" &&
    value.object.type === "Identifier" &&
    value.object.name === target.name
  );
}

function remembersSeen(loop: Node): boolean {
  return someWithin(loop, (inner) => calledMethod(inner) === "has");
}

export const outsideTextRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse the readers of the platform that accept more than the format says, or that run as deep or as long as the sender chooses.",
    },
    messages: {
      date: "Date.parse accepts many formats and reads a date without a zone in the host's own zone. Check the text first: z.iso.datetime({ offset: true }).transform((value) => Date.parse(value)). A Retry-After goes through retryAfterMs (src/core/kernel/retry-after.ts).",
      mark: "url.search and url.hash are also empty for an address that ends in a bare ? or #, so this check lets it through. Test the address text for the mark: /[?#]/u.",
      cause:
        "An error can be its own cause, so this walk may never end. Keep the visited errors in a Set and stop at one you have seen.",
      depth:
        "z.lazy goes one call deeper for each level, so nested input from outside overflows the stack. Parse one level with z.unknown() children and walk the levels with a list.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const method = calledMethod(call);

        if (method === "lazy" && readsFrom(call, "z")) {
          context.report({ node: call, messageId: "depth" });
        }

        if (method !== "parse" || !readsFrom(call, "Date")) return;

        if (!isZonedTemplate(call.arguments[0]) && !followsIsoSchema(call)) {
          context.report({ node: call, messageId: "date" });
        }
      },
      BinaryExpression(node) {
        const { left, right, operator } = node;

        if (!EQUALITIES.has(operator)) return;

        if ((isMark(left) && isEmptyText(right)) || (isMark(right) && isEmptyText(left))) {
          context.report({ node, messageId: "mark" });
        }
      },
      AssignmentExpression(node) {
        const loop = enclosing(node, LOOPS);

        if (stepsToCause(node.left, node.right) && loop !== null && !remembersSeen(loop)) {
          context.report({ node, messageId: "cause" });
        }
      },
    };
  },
});
