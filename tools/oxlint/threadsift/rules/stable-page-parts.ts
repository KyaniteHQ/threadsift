import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import {
  calledMember,
  calledName,
  functionAround,
  memberName,
  moduleFunctions,
  nodesIn,
  ownNodesOf,
} from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const DESCRIBES = "aria-describedby";
const REFUSES = "aria-invalid";
const FILLS = new Set(["replaceChildren", "append", "prepend"]);
const TAKES_FOCUS = new Set(["button", "input", "a", "select", "textarea", "summary"]);
const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "search",
  "submit",
]);

function keyOf({ key }: Readonly<{ key: Node }>): string | null {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : null;
}

function announces(property: Readonly<{ key: Node; value: Node }>): boolean {
  const key = keyOf(property);

  if (key === "aria-live") return true;

  return (
    key === "role" &&
    property.value.type === "Literal" &&
    ["status", "alert", "log"].includes(String(property.value.value))
  );
}

function createdTag(node: Node): string | null {
  if (node.type !== "CallExpression") return null;

  const [tag] = node.arguments;
  const creates =
    (node.callee.type === "Identifier" && node.callee.name === "element") ||
    calledMember(node) === "createElement";

  return creates && tag?.type === "Literal" ? String(tag.value) : null;
}

function isTyped(input: Node): boolean {
  const attributes = input.type === "CallExpression" ? input.arguments[1] : undefined;

  if (attributes?.type !== "ObjectExpression") return true;

  return !attributes.properties.some(
    (property) =>
      property.type === "Property" &&
      keyOf(property) === "type" &&
      property.value.type === "Literal" &&
      NOT_TYPED.has(String(property.value.value)),
  );
}

function hasForm(program: Node): boolean {
  return nodesIn(program).some((node) => createdTag(node) === "form");
}

function makesControl(program: ESTree.Program, node: Node): boolean {
  const functions = moduleFunctions(program);
  const parts = new Set(nodesIn(node));

  for (const part of parts) {
    const name = calledName(part);

    if (TAKES_FOCUS.has(createdTag(part) ?? "") || /button$/iu.test(name ?? "")) return true;

    const made = functions.get(name ?? "");

    if (made !== undefined) for (const each of nodesIn(made)) parts.add(each);
  }

  return false;
}

function containerOf(node: Node): string | null {
  return node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    node.callee.object.type === "Identifier" &&
    FILLS.has(calledMember(node) ?? "")
    ? node.callee.object.name
    : null;
}

function holdsControls(program: ESTree.Program, call: ESTree.CallExpression): boolean {
  const container = containerOf(call);
  const fills = nodesIn(program).filter(
    (node) => node === call || (container !== null && containerOf(node) === container),
  );

  return fills.some(
    (node) =>
      node.type === "CallExpression" &&
      node.arguments.some((argument) => makesControl(program, argument)),
  );
}

function targetsOf(program: Node, attribute: string): ReadonlySet<string> {
  return new Set(
    nodesIn(program).flatMap((node) => {
      if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return [];

      const [name] = node.arguments;
      const { object } = node.callee;

      return calledMember(node) === "setAttribute" &&
        name?.type === "Literal" &&
        name.value === attribute &&
        object.type === "Identifier"
        ? [object.name]
        : [];
    }),
  );
}

function isTied(program: Node, input: string, attribute: string): boolean {
  const targets = targetsOf(program, attribute);

  return (
    targets.has(input) ||
    nodesIn(program).some(
      (node) =>
        node.type === "Property" &&
        node.value.type === "Identifier" &&
        node.value.name === input &&
        targets.has(keyOf(node) ?? ""),
    )
  );
}

export const stablePagePartsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the parts of an Extension page that a screen reader and the keyboard hold on to: live regions made once, focus moved when its control is replaced, inputs tied to their hint and refusal.",
    },
    messages: {
      region:
        "This live region is made each time the function runs, so a screen reader may not announce it. Make the element once at the top of the module and change its text with say().",
      focus:
        "This replaces elements that can hold the keyboard focus, which then falls to the page body. Use replaceControls (extension/lib/page-look.ts), which moves the focus to the heading.",
      field:
        "Nothing ties {{input}} to its hint or its refusal. Set aria-describedby to both ids, and aria-invalid when the value is refused.",
    },
  },
  createOnce(context) {
    return {
      Property(node) {
        const call = node.parent.parent;

        if (call !== null && createdTag(call) !== null && announces(node) && functionAround(node)) {
          context.report({ node: call, messageId: "region" });
        }
      },
      CallExpression(node) {
        const scope = functionAround(node);

        if (scope === null || calledMember(node) !== "replaceChildren") return;

        if (
          !ownNodesOf(scope).some((each) => memberName(each) === "activeElement") &&
          holdsControls(context.sourceCode.ast, node)
        ) {
          context.report({ node, messageId: "focus" });
        }
      },
      VariableDeclarator(node) {
        const { id, init } = node;

        if (id.type !== "Identifier" || init === null || createdTag(init) !== "input") return;

        const { ast } = context.sourceCode;

        if (!isTyped(init) || !hasForm(ast)) return;

        if (!isTied(ast, id.name, DESCRIBES) || !isTied(ast, id.name, REFUSES)) {
          context.report({ node, messageId: "field", data: { input: id.name } });
        }
      },
    };
  },
});
