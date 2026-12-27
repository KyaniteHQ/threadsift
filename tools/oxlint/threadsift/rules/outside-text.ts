import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  calledName,
  enclosing,
  FUNCTIONS,
  keyOf,
  LOOPS,
  namesWithin,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const MARKS: ReadonlySet<string | null> = new Set(["hash", "search"]);

const COMPARISONS: ReadonlySet<string> = new Set(["===", "!==", ">", "<", ">=", "<="]);

const BOUNDS: ReadonlySet<string> = new Set([">", "<", ">=", "<="]);

const CALLS: ReadonlySet<string> = new Set(["CallExpression"]);

const TO_NUMBER: ReadonlySet<string | null> = new Set(["getTime", "valueOf"]);

function isEmpty(node: Node): boolean {
  return node.type === "Literal" && (node.value === "" || node.value === 0);
}

function isUrl(context: Context, node: Node): boolean {
  if (node.type === "Identifier" && /ur[il]$|^(?:address|link|parsed)$/iu.test(node.name)) {
    return true;
  }

  const made = resolved(context, node);

  return (
    made.type === "NewExpression" && made.callee.type === "Identifier" && made.callee.name === "URL"
  );
}

function isMark(context: Context, node: Node): boolean {
  if (node.type === "MemberExpression") {
    return propertyOf(node) === "length"
      ? isMark(context, node.object)
      : MARKS.has(propertyOf(node)) && isUrl(context, node.object);
  }

  if (node.type !== "Identifier") return false;

  const declared = definitionOf(context, node)?.node;

  if (declared?.type !== "VariableDeclarator" || declared.init === null) return false;

  if (declared.id.type !== "ObjectPattern") return isMark(context, declared.init);

  const property = declared.id.properties.find((each) => namesWithin(each, node.name));

  return property !== undefined && MARKS.has(keyOf(property)) && isUrl(context, declared.init);
}

function isCondition(node: Node): boolean {
  const { parent } = node;

  if (parent === null) return false;

  if (parent.type === "UnaryExpression") return parent.operator === "!";

  if (parent.type === "LogicalExpression") return parent.operator !== "??" && isCondition(parent);

  return "test" in parent && parent.test === node;
}

function namesObject(call: ESTree.CallExpression, object: string): boolean {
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

function followsIsoSchema(read: Node): boolean {
  const transform = enclosing(read, CALLS);

  return (
    transform?.type === "CallExpression" &&
    calledMethod(transform) === "transform" &&
    someWithin(transform.callee, (inner) => propertyOf(inner) === "iso") &&
    !someWithin(transform.callee, (inner) => keyOf(inner) === "local")
  );
}

function isDateOf(context: Context, node: Node): ESTree.NewExpression | null {
  const made = resolved(context, node);

  return made.type === "NewExpression" &&
    made.callee.type === "Identifier" &&
    made.callee.name === "Date" &&
    made.arguments.length === 1
    ? made
    : null;
}

function isDeclaredAs(context: Context, node: Node, keyword: string): boolean {
  const name = node.type === "Identifier" ? definitionOf(context, node)?.name : undefined;

  return (
    name !== undefined &&
    "typeAnnotation" in name &&
    name.typeAnnotation !== null &&
    name.typeAnnotation !== undefined &&
    someWithin(name.typeAnnotation, ({ type }) => type === keyword)
  );
}

function isNumeric(context: Context, node: Node): boolean {
  return calledMethod(node) === "now" || isDeclaredAs(context, node, "TSNumberKeyword");
}

function isText(context: Context, node: Node): boolean {
  return calledMethod(node) === "get" || isDeclaredAs(context, node, "TSStringKeyword");
}

function readsText(context: Context, made: ESTree.NewExpression): boolean {
  const [text] = made.arguments;

  return (
    text !== undefined &&
    isDateOf(context, made) !== null &&
    isText(context, resolved(context, text)) &&
    !isNumeric(context, text)
  );
}

function textReadAsDate(context: Context, call: ESTree.CallExpression): Node | null {
  if (calledMethod(call) === "parse" && namesObject(call, "Date")) return call;

  const { callee } = call;

  const date =
    callee.type === "MemberExpression" && TO_NUMBER.has(calledMethod(call))
      ? callee.object
      : calledName(call) === "Number"
        ? call.arguments[0]
        : undefined;

  const made = date === undefined ? null : isDateOf(context, date);
  const [text] = made?.arguments ?? [];

  return made === null ||
    text === undefined ||
    isNumeric(context, resolved(context, text)) ||
    readsText(context, made)
    ? null
    : made;
}

function nextError(context: Context, target: string, value: Node): boolean {
  const given = resolved(context, value);

  return someWithin(
    given,
    (inner) =>
      inner.type === "MemberExpression" &&
      propertyOf(inner) === "cause" &&
      inner.object.type === "Identifier" &&
      inner.object.name === target,
  );
}

function remembersSeen(walk: Node, name: string): boolean {
  return someWithin(
    walk,
    (inner) =>
      inner.type === "CallExpression" &&
      calledMethod(inner) === "has" &&
      inner.arguments.some((argument) => namesWithin(argument, name)),
  );
}

function countsSteps(walk: Node): boolean {
  return (
    "test" in walk &&
    walk.test !== null &&
    someWithin(
      walk.test,
      (inner) => inner.type === "BinaryExpression" && BOUNDS.has(inner.operator),
    )
  );
}

function callsItself(context: Context, call: ESTree.CallExpression, self: Node): boolean {
  return call.callee.type === "Identifier" && resolved(context, call.callee) === self;
}

function recursesOverCause(context: Context, call: ESTree.CallExpression): boolean {
  const self = enclosing(call, FUNCTIONS);

  if (self === null || !callsItself(context, call, self)) return false;

  const caused = call.arguments.find((argument) => {
    const given = resolved(context, argument);

    return propertyOf(given) === "cause";
  });

  const held = caused === undefined ? null : resolved(context, caused);

  return (
    held?.type === "MemberExpression" &&
    held.object.type === "Identifier" &&
    !remembersSeen(self, held.object.name)
  );
}

function isRecursiveGetter(context: Context, property: Node): boolean {
  if (property.type !== "Property" || property.kind !== "get") return false;

  return someWithin(property.value, (inner) => {
    if (inner.type !== "Identifier") return false;

    const declared = definitionOf(context, inner)?.node;

    return (
      declared?.type === "VariableDeclarator" &&
      declared.init !== null &&
      declared.range[0] <= property.range[0] &&
      property.range[1] <= declared.range[1]
    );
  });
}

export const outsideTextRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse the readers of the platform that accept more than the format says, or that run as deep or as long as the sender chooses.",
    },
    messages: {
      date: "This reads any text that looks like a date, and a date without a zone in the host's own zone. Check the text first: z.iso.datetime({ offset: true }).transform((value) => Date.parse(value)). A Retry-After goes through retryAfterMs (src/core/kernel/retry-after.ts).",
      mark: "url.search and url.hash are also empty for an address that ends in a bare ? or #, so this check lets it through. Test the address text for the mark: /[?#]/u.",
      cause:
        "An error can be its own cause, so this walk may never end. Keep the visited errors in a Set and stop at one you have seen.",
      depth:
        "A schema that names itself goes one call deeper for each level, so nested input from outside overflows the stack. Parse one level with z.unknown() children and walk the levels with a list.",
    },
  },
  createOnce(context) {
    return {
      Property(property) {
        if (isRecursiveGetter(context, property)) {
          context.report({ node: property, messageId: "depth" });
        }
      },
      NewExpression(made) {
        if (readsText(context, made) && !followsIsoSchema(made)) {
          context.report({ node: made, messageId: "date" });
        }
      },
      CallExpression(call) {
        if (calledMethod(call) === "lazy" && namesObject(call, "z")) {
          context.report({ node: call, messageId: "depth" });
        }

        if (recursesOverCause(context, call)) context.report({ node: call, messageId: "cause" });

        const read = textReadAsDate(context, call);

        if (read === null) return;

        const [text] = "arguments" in read ? read.arguments : [];

        if (!isZonedTemplate(text) && !followsIsoSchema(call)) {
          context.report({ node: call, messageId: "date" });
        }
      },
      MemberExpression(node) {
        if (isMark(context, node) && isCondition(node)) {
          context.report({ node, messageId: "mark" });
        }
      },
      Identifier(node) {
        if (isCondition(node) && isMark(context, node)) {
          context.report({ node, messageId: "mark" });
        }
      },
      BinaryExpression(node) {
        const { left, right, operator } = node;

        if (!COMPARISONS.has(operator)) return;

        if (
          (isMark(context, left) && isEmpty(right)) ||
          (isMark(context, right) && isEmpty(left))
        ) {
          context.report({ node, messageId: "mark" });
        }
      },
      AssignmentExpression({ left, right }) {
        const loop = left.type === "Identifier" ? enclosing(left, LOOPS) : null;

        if (left.type !== "Identifier" || loop === null) return;

        if (!nextError(context, left.name, right)) return;

        if (!remembersSeen(loop, left.name) && !countsSteps(loop)) {
          context.report({ node: left, messageId: "cause" });
        }
      },
    };
  },
});
