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
import type { FunctionNode } from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const DESCRIBES = "aria-describedby";
const REFUSES = "aria-invalid";
const FILLS = new Set(["replaceChildren", "append", "prepend"]);
const TAKES_FOCUS = new Set(["button", "input", "a", "select", "textarea", "summary"]);
const FIELDS = new Set(["input", "select", "textarea"]);
const EMPTIES = new Set(["textContent", "innerHTML", "innerText"]);
const TAKES_AWAY = new Set(["remove", "replaceWith"]);
const REFUSAL_TONES = new Set(["warn", "error", "danger"]);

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

function attributesOf(created: Node): ReadonlyMap<string, Node> {
  const attributes = created.type === "CallExpression" ? created.arguments[1] : undefined;

  return new Map(
    attributes?.type === "ObjectExpression"
      ? attributes.properties.flatMap((property) =>
          property.type === "Property" ? [[keyOf(property) ?? "", property.value] as const] : [],
        )
      : [],
  );
}

interface Parts {
  readonly nodes: ReadonlyArray<Node>;
  readonly values: ReadonlyMap<string, Node>;
  readonly functions: ReadonlyMap<string, FunctionNode>;
  readonly fills: ReadonlyMap<string, ReadonlyArray<Node>>;
}

const known = new WeakMap<ESTree.Program, Parts>();

function filled(node: Node): readonly [string, ReadonlyArray<Node>] | null {
  if (node.type !== "CallExpression") return null;

  const [container, ...controls] = node.arguments;

  if (calledName(node) === "replaceControls" && container?.type === "Identifier") {
    return [container.name, controls];
  }

  const name = targetOf(node.callee);

  return name !== null && FILLS.has(calledMember(node) ?? "") ? [name, node.arguments] : null;
}

function partsOf(program: ESTree.Program): Parts {
  const before = known.get(program);

  if (before !== undefined) return before;

  const nodes = program.body.flatMap((statement) => nodesIn(statement));
  const fills = Map.groupBy(
    nodes.flatMap((node) => {
      const [name, children] = filled(node) ?? ["", []];

      return children.map((child) => ({ name, child }));
    }),
    ({ name }) => name,
  );
  const parts: Parts = {
    nodes,
    values: new Map(
      nodes.flatMap((node) =>
        node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.init !== null
          ? [[node.id.name, node.init] as const]
          : [],
      ),
    ),
    functions: moduleFunctions(program),
    fills: new Map(Array.from(fills, ([name, each]) => [name, each.map(({ child }) => child)])),
  };

  known.set(program, parts);

  return parts;
}

function valuesOf(program: ESTree.Program): ReadonlyMap<string, Node> {
  return partsOf(program).values;
}

function makesControl(node: Node): boolean {
  return TAKES_FOCUS.has(createdTag(node) ?? "") || /button$/iu.test(calledName(node) ?? "");
}

function containsControl(program: ESTree.Program, node: Node): boolean {
  const { values, functions, fills } = partsOf(program);
  const parts = new Set(nodesIn(node));

  for (const part of parts) {
    if (makesControl(part)) return true;

    const name = part.type === "Identifier" ? part.name : null;
    const made = name === null ? functions.get(calledName(part) ?? "") : values.get(name);

    for (const more of [made ?? [], fills.get(name ?? "") ?? []].flat()) {
      for (const each of nodesIn(more)) parts.add(each);
    }
  }

  return false;
}

function targetOf(node: Node): string | null {
  if (node.type === "ChainExpression") return targetOf(node.expression);

  return node.type === "MemberExpression" && node.object.type === "Identifier"
    ? node.object.name
    : null;
}

function holdsControl(program: ESTree.Program, name: string): boolean {
  const { values, fills } = partsOf(program);

  return [values.get(name) ?? [], fills.get(name) ?? []]
    .flat()
    .some((each) => containsControl(program, each));
}

function hides(node: Node): boolean {
  if (node.type === "AssignmentExpression") {
    return (
      memberName(node.left) === "hidden" &&
      !(node.right.type === "Literal" && node.right.value === false)
    );
  }

  const [name] = node.type === "CallExpression" ? node.arguments : [];

  return (
    ["setAttribute", "toggleAttribute"].includes(calledMember(node) ?? "") &&
    name?.type === "Literal" &&
    name.value === "hidden"
  );
}

function lostWith(program: ESTree.Program, node: Node): boolean {
  if (node.type === "AssignmentExpression") {
    const name = targetOf(node.left);

    if (name === null) return false;

    if (hides(node)) return holdsControl(program, name);

    const made = valuesOf(program).get(name);

    return (
      EMPTIES.has(memberName(node.left) ?? "") &&
      !(made !== undefined && makesControl(made)) &&
      holdsControl(program, name)
    );
  }

  if (node.type !== "CallExpression") return false;

  const name = targetOf(node.callee);
  const method = calledMember(node) ?? "";

  if (method === "replaceChildren") {
    return (
      node.arguments.some((argument) => containsControl(program, argument)) ||
      (name !== null && holdsControl(program, name))
    );
  }

  return name !== null && (TAKES_AWAY.has(method) || hides(node)) && holdsControl(program, name);
}

function targetIn(node: Node): string | null {
  if (node.type === "AssignmentExpression") return targetOf(node.left);

  return node.type === "CallExpression" ? targetOf(node.callee) : null;
}

function movesFocus(node: Node, lost: Node): boolean {
  if (calledMember(node) !== "focus" || node.range[0] < lost.range[1]) return false;

  const block = node.parent?.parent;

  return (
    block?.type === "BlockStatement" &&
    block.range[0] <= lost.range[0] &&
    lost.range[1] <= block.range[1]
  );
}

function asksForFocus(node: Node, target: string | null): boolean {
  if (node.type !== "CallExpression" && node.type !== "BinaryExpression") return false;

  const parts = nodesIn(node);

  return (
    parts.some((each) => memberName(each) === "activeElement") &&
    (target === null || parts.some((each) => each.type === "Identifier" && each.name === target))
  );
}

function keepsFocus(scope: Node, lost: Node): boolean {
  const target = targetIn(lost);

  return ownNodesOf(scope).some((node) => movesFocus(node, lost) || asksForFocus(node, target));
}

function isHint(program: ESTree.Program, node: Node): boolean {
  const made = node.type === "Identifier" ? valuesOf(program).get(node.name) : node;

  if (made === undefined || createdTag(made) === null) return false;

  const attributes = attributesOf(made);

  return ["class", "id"].some((key) => {
    const value = attributes.get(key);

    return value?.type === "Literal" && /hint|help|description/iu.test(String(value.value));
  });
}

function hasHint(program: ESTree.Program, input: string): boolean {
  return partsOf(program).nodes.some((node) => {
    if (node.type !== "CallExpression") return false;

    const together = node.arguments.flatMap((argument) =>
      argument.type === "CallExpression" && createdTag(argument) !== null
        ? [argument, ...argument.arguments]
        : [argument],
    );

    return (
      together.some((each) => each.type === "Identifier" && each.name === input) &&
      together.some((each) => isHint(program, each))
    );
  });
}

function refuses(statement: ESTree.IfStatement): boolean {
  const { consequent } = statement;
  const last = consequent.type === "BlockStatement" ? consequent.body.at(-1) : consequent;

  return nodesIn(consequent).some(
    (node) =>
      (node.type === "Literal" && REFUSAL_TONES.has(String(node.value))) ||
      (last?.type === "ReturnStatement" &&
        node.type === "AssignmentExpression" &&
        memberName(node.left) === "textContent"),
  );
}

function isRefused(program: ESTree.Program, input: string): boolean {
  const readsInput = (scope: Node): boolean =>
    nodesIn(scope).some((node) => memberName(node) === "value" && targetOf(node) === input);
  const values = valuesOf(program);

  return partsOf(program).nodes.some(
    (node) =>
      node.type === "IfStatement" &&
      refuses(node) &&
      nodesIn(node.test).some((each) => {
        const made = each.type === "Identifier" ? values.get(each.name) : each;

        return made !== undefined && createdTag(made) === null && readsInput(made);
      }),
  );
}

function targetsOf(program: ESTree.Program, attribute: string): ReadonlySet<string> {
  return new Set(
    partsOf(program).nodes.flatMap((node) => {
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

function isTied(program: ESTree.Program, input: string, attribute: string): boolean {
  const made = valuesOf(program).get(input);

  if (made !== undefined && attributesOf(made).has(attribute)) return true;

  const targets = targetsOf(program, attribute);

  return (
    targets.has(input) ||
    partsOf(program).nodes.some(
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
        "This takes away an element that can hold the keyboard focus, which then falls to the page body. Replace controls with replaceControls (extension/lib/page-look.ts); before you hide or remove one, move the focus when it holds document.activeElement.",
      hint: "Nothing ties {{input}} to its hint, so a screen reader does not read it with the field. Set aria-describedby on the field to the id of the hint.",
      refusal:
        "This refuses what stands in {{input}} and says so only in the status text. Set aria-invalid on the field, tie it to the message with aria-describedby and move the focus to it.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (createdTag(node) === "output" && functionAround(node)) {
          context.report({ node, messageId: "region" });
        }
      },
      Property(node) {
        const call = node.parent.parent;

        if (call !== null && createdTag(call) !== null && announces(node) && functionAround(node)) {
          context.report({ node: call, messageId: "region" });
        }
      },
      Program(program) {
        for (const node of partsOf(program).nodes) {
          const scope = functionAround(node);

          if (scope !== null && lostWith(program, node) && !keepsFocus(scope, node)) {
            context.report({ node, messageId: "focus" });
          }
        }
      },
      VariableDeclarator(node) {
        const { id, init } = node;

        if (id.type !== "Identifier" || init === null || !FIELDS.has(createdTag(init) ?? "")) {
          return;
        }

        const { ast } = context.sourceCode;
        const data = { input: id.name };

        if (hasHint(ast, id.name) && !isTied(ast, id.name, DESCRIBES)) {
          context.report({ node, messageId: "hint", data });
        }

        if (isRefused(ast, id.name) && !isTied(ast, id.name, REFUSES)) {
          context.report({ node, messageId: "refusal", data });
        }
      },
    };
  },
});
