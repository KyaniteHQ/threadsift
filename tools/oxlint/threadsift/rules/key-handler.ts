import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";

const MODIFIERS = ["altKey", "ctrlKey", "metaKey"];
const SHIFTED = /^(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/u;

interface Press {
  readonly node: ESTree.Node;
  readonly key: string;
}

function handlerOf(node: ESTree.Node): FunctionNode | null {
  let at: ESTree.Node | null = node;

  while (at !== null && !isFunction(at)) at = at.parent;

  return at;
}

function comparedKey(node: ESTree.BinaryExpression): string | null {
  const sides = [node.left, node.right];
  const reads = sides.some(
    (side) =>
      (side.type === "MemberExpression" &&
        side.property.type === "Identifier" &&
        side.property.name === "key" &&
        side.object.type === "Identifier" &&
        /^e(?:v|vent)?$|Event$/u.test(side.object.name)) ||
      (side.type === "Identifier" && side.name === "key"),
  );
  const literal = sides.find((side) => side.type === "Literal");

  return reads && literal?.type === "Literal" && typeof literal.value === "string"
    ? literal.value
    : null;
}

function isKeyName(key: string): boolean {
  return key === "Escape" || key === "Tab" || SHIFTED.test(key) || /^\S$/u.test(key);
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

export const keyHandlerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A key handler leaves a key that another handler, the browser or the operating system owns.",
    },
    messages: {
      escape:
        "Another handler may have used this Escape already, to close a tooltip or a panel. Do nothing when event.defaultPrevented is true, and call event.preventDefault() when this handler acts.",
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

    return {
      before() {
        presses = [];
        functions = [];
      },
      FunctionDeclaration: keep,
      FunctionExpression: keep,
      ArrowFunctionExpression: keep,
      BinaryExpression(node) {
        const key = comparedKey(node);

        if (key !== null && isKeyName(key)) presses.push({ node, key });
      },
      "Program:exit"() {
        for (const { node, key } of presses) {
          const handler = handlerOf(node);

          if (handler === null) continue;

          const name = nameOf(handler);

          if (onlyForRelease(context, name)) continue;

          const own = context.sourceCode.getText(handler);
          const text = `${own}\n${callersOf(context, name, functions)}`;

          if (!/\bevent\b|\bKeyboardEvent\b/iu.test(text)) continue;

          const helped = mentions(text, "hasModifier");

          if (key === "Tab") {
            if (mentions(text, "preventDefault")) context.report({ node, messageId: "tab" });
          } else if (key === "Escape") {
            if (!mentions(text, "defaultPrevented")) context.report({ node, messageId: "escape" });
          } else if (!helped && !MODIFIERS.every((modifier) => mentions(text, modifier))) {
            context.report({ node, messageId: "modifiers" });
          } else if (!helped && SHIFTED.test(key) && !mentions(text, "shiftKey")) {
            context.report({ node, messageId: "shift" });
          }
        }
      },
    };
  },
});
