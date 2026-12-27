import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";
import {
  entriesOf,
  isReference,
  memberName,
  readOf,
  valueOf,
  withoutCase,
} from "../shared/values.ts";

const MODIFIERS = ["altKey", "ctrlKey", "metaKey"];
const SHIFTED = /^(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/u;
const EACH = /^(?:every|filter|find|findIndex|flatMap|forEach|includes|map|some)$/u;

interface Press {
  readonly node: ESTree.Node;
  readonly key: string;
  readonly ofEvent: boolean;
}

function handlerOf(node: ESTree.Node): FunctionNode | null {
  let at: ESTree.Node | null = node;

  while (at !== null) {
    if (isFunction(at)) {
      const { parent } = at;
      const inner =
        parent?.type === "CallExpression" &&
        parent.callee.type === "MemberExpression" &&
        EACH.test(memberName(parent.callee) ?? "");

      if (!inner) return at;
    }

    at = at.parent;
  }

  return null;
}

function listensToKeys({ parent }: FunctionNode): boolean {
  if (parent?.type === "JSXExpressionContainer") {
    return (
      parent.parent.type === "JSXAttribute" &&
      parent.parent.name.type === "JSXIdentifier" &&
      parent.parent.name.name.startsWith("onKey")
    );
  }

  const [event] = parent?.type === "CallExpression" ? parent.arguments : [];

  return event?.type === "Literal" && /^key(?:down|press|up)$/u.test(String(event.value));
}

function isEvent(context: Context, node: ESTree.Node): boolean {
  if (node.type === "ObjectPattern") {
    return (
      /Keyboard\w*Event/u.test(context.sourceCode.getText(node)) ||
      (isFunction(node.parent) && listensToKeys(node.parent))
    );
  }

  if (node.type === "MemberExpression") return memberName(node) === "nativeEvent";

  if (node.type !== "Identifier") return false;

  if (/^(?:e|ev|evt|event)$|Event$/u.test(node.name)) return true;

  const handler = handlerOf(node);

  return (
    handler !== null &&
    handler.params.some((parameter) => {
      const text = context.sourceCode.getText(parameter);

      return (
        new RegExp(String.raw`^${node.name}\s*:.*Keyboard\w*Event`, "su").test(text) ||
        (text === node.name && listensToKeys(handler))
      );
    })
  );
}

function keyRead(context: Context, node: ESTree.Node): "event" | "name" | null {
  const at = withoutCase(valueOf(context, withoutCase(node)));
  const read = readOf(context, at);

  if (read !== null) {
    return /^(?:key|code)$/u.test(read.name) && isEvent(context, read.from) ? "event" : null;
  }

  return isReference(at) && at.name === "key" ? "name" : null;
}

function keysIn(context: Context, node: ESTree.Node): Array<string> {
  const at = valueOf(context, node);

  if (at.type === "Literal") return typeof at.value === "string" ? [at.value] : [];

  if (at.type === "ObjectExpression") return [...entriesOf(at).keys()];

  if (at.type === "NewExpression") {
    return at.arguments.flatMap((argument) => keysIn(context, argument));
  }

  return at.type === "ArrayExpression"
    ? at.elements.flatMap((each) => {
        if (each === null) return [];

        const [first] = each.type === "ArrayExpression" ? each.elements : [each];

        return first === null || first === undefined ? [] : keysIn(context, first);
      })
    : [];
}

function isKeyName(key: string): boolean {
  return (
    key === "Escape" || key === "Tab" || SHIFTED.test(key) || /^(?:\S|Key[A-Z]|Slash)$/u.test(key)
  );
}

function mentions(text: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\b`, "u").test(text);
}

function nameOf(handler: FunctionNode): string | null {
  const { parent } = handler;

  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }

  return handler.id?.name ?? null;
}

function onlyForRelease(context: Context, name: string | null): boolean {
  return (
    name !== null &&
    new RegExp(String.raw`addEventListener\(\s*"keyup",\s*${name}\b`, "u").test(
      context.sourceCode.text,
    )
  );
}

function callersOf(
  context: Context,
  name: string | null,
  functions: ReadonlyArray<FunctionNode>,
): string {
  if (name === null) return "";

  const calls = new RegExp(String.raw`(?<!function )\b${name}\(`, "u");

  return functions
    .flatMap((each) => {
      const text = context.sourceCode.getText(each);

      return calls.test(text) ? [text] : [];
    })
    .join("\n");
}

function problemOf(key: string, text: string): "escape" | "modifiers" | "shift" | "tab" | null {
  if (key === "Tab") return mentions(text, "preventDefault") ? "tab" : null;

  if (key === "Escape") {
    return mentions(text, "defaultPrevented") && mentions(text, "preventDefault") ? null : "escape";
  }

  if (mentions(text, "hasModifier")) return null;

  if (!MODIFIERS.every((modifier) => mentions(text, modifier))) return "modifiers";

  return SHIFTED.test(key) && !mentions(text, "shiftKey") ? "shift" : null;
}

export const keyHandlerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A key handler leaves a key that another handler, the browser or the operating system owns.",
    },
    messages: {
      escape:
        "Another handler may have used this Escape already, to close a tooltip or a panel. Do nothing when event.defaultPrevented is true, and call event.preventDefault() when this handler acts, so the next one leaves it.",
      modifiers:
        "This handler also takes the key when a modifier is held, which is a shortcut of the browser. Leave it when hasModifier(event) of web/src/base/routing.ts is true.",
      shift:
        "Shift with this key extends a selection or goes the other way, and event.key does not show it. Leave the key when event.shiftKey is true, or ask hasModifier(event).",
      tab: "A modal dialog opened with showModal() holds the focus itself and still lets Tab reach the browser. Do not move or stop Tab in a handler.",
    },
  },
  createOnce(context) {
    let presses: Array<Press> = [];
    let functions: Array<FunctionNode> = [];

    const keep = (node: FunctionNode): void => {
      functions.push(node);
    };

    const compare = (node: ESTree.Node, read: ESTree.Node, with_: ESTree.Node): void => {
      const from = keyRead(context, read);

      if (from === null) return;

      for (const key of keysIn(context, with_)) {
        if (isKeyName(key)) presses.push({ node, key, ofEvent: from === "event" });
      }
    };

    return {
      before() {
        presses = [];
        functions = [];
      },
      FunctionDeclaration: keep,
      FunctionExpression: keep,
      ArrowFunctionExpression: keep,
      BinaryExpression(node) {
        if (/^[!=]==?$/u.test(node.operator)) {
          compare(node, node.left, node.right);
          compare(node, node.right, node.left);
        } else if (node.operator === "in") {
          compare(node, node.left, node.right);
        }
      },
      SwitchStatement(node) {
        for (const { test } of node.cases) {
          if (test !== null) compare(test, node.discriminant, test);
        }
      },
      MemberExpression(node) {
        if (node.computed) compare(node, node.property, node.object);
      },
      CallExpression(node) {
        const [asked] = node.arguments;

        if (
          asked !== undefined &&
          node.callee.type === "MemberExpression" &&
          /^(?:get|includes)$/u.test(memberName(node.callee) ?? "")
        ) {
          compare(node, asked, node.callee.object);
        }
      },
      "Program:exit"() {
        const told = new Set<string>();

        for (const { node, key, ofEvent } of presses) {
          const handler = handlerOf(node);

          if (handler === null) continue;

          const name = nameOf(handler);

          if (onlyForRelease(context, name)) continue;

          const text = `${context.sourceCode.getText(handler)}\n${callersOf(context, name, functions)}`;

          if (!ofEvent && !/\bevent\b|\bKeyboardEvent\b/iu.test(text)) continue;

          const messageId = problemOf(key, text);
          const place = `${String(node.range[0])} ${messageId ?? ""}`;

          if (messageId === null || told.has(place)) continue;

          told.add(place);
          context.report({ node, messageId });
        }
      },
    };
  },
});
