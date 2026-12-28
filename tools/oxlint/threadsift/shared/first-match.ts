import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, resolved } from "./bindings.ts";
import { initOf, isFunction, methodOf, receiverOf, unwrapped } from "./test-syntax.ts";
import { keyOf } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const MAX_DEPTH = 6;
const PRESENCE: ReadonlySet<string> = new Set(["attached", "detached", "hidden"]);
const PRESENCE_MATCHERS: ReadonlySet<string> = new Set(["toBeAttached", "toBeHidden"]);
const VISIBLE_MEMBER = /:visible\b/u;
const VISIBLE_ALL = />>\s*visible=true\s*$/u;
const COMBINATORS: ReadonlySet<string> = new Set([" ", ">", "+", "~", "\n", "\t"]);
const ALTERNATIVES = /^:(?:is|where)\((.*)\)$/su;
const GROUPED = /:(?:is|where)\([^()]*,[^()]*\)/u;

function memberOf(context: Context, node: ESTree.MemberExpression): Node | null {
  const object = resolved(context, node.object);
  const name = !node.computed && node.property.type === "Identifier" ? node.property.name : null;

  if (object.type !== "ObjectExpression" || name === null) return null;

  const found = object.properties.find((each) => keyOf(each) === name);

  return found?.type === "Property" ? found.value : null;
}

function joinedText(context: Context, call: Call, depth: number): string | null {
  const receiver = receiverOf(call);
  const list = receiver === null ? null : resolved(context, receiver);

  if (methodOf(call) !== "join" || list?.type !== "ArrayExpression") return null;

  const [separator] = call.arguments;
  const between = separator === undefined ? "," : selectorText(context, separator, depth - 1);

  return list.elements
    .map((each) => (each === null ? "" : (selectorText(context, each, depth - 1) ?? "x")))
    .join(between ?? ",");
}

function selectorText(context: Context, node: Node, depth = MAX_DEPTH): string | null {
  const source = resolved(context, node);
  const part = (inner: Node): string => selectorText(context, inner, depth - 1) ?? "x";

  if (depth === 0) return null;
  if (source.type === "Literal") return typeof source.value === "string" ? source.value : null;

  if (source.type === "TemplateLiteral") {
    return source.quasis
      .map((quasi, at) => {
        const filled = source.expressions[at];

        return `${quasi.value.cooked ?? ""}${filled === undefined ? "" : part(filled)}`;
      })
      .join("");
  }

  if (source.type === "BinaryExpression") {
    return source.operator === "+" ? `${part(source.left)}${part(source.right)}` : null;
  }

  if (source.type === "MemberExpression") {
    const value = memberOf(context, source);

    return value === null ? null : selectorText(context, value, depth - 1);
  }

  return source.type === "CallExpression" ? joinedText(context, source, depth) : null;
}

function membersOf(selector: string): ReadonlyArray<string> {
  const members: Array<string> = [""];
  let open = 0;
  let quote = "";

  for (const character of selector) {
    if (quote !== "") quote = character === quote ? "" : quote;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") open += 1;
    else if (character === ")" || character === "]") open -= 1;

    if (character === "," && open === 0 && quote === "") members.push("");
    else members[members.length - 1] += character;
  }

  return members;
}

function selectedOf(member: string): string {
  let selected = "";
  let apart = false;
  let open = 0;
  let quote = "";

  for (const character of member.trim()) {
    const combines = quote === "" && open === 0 && COMBINATORS.has(character);

    if (quote !== "") quote = character === quote ? "" : quote;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") open += 1;
    else if (character === ")" || character === "]") open -= 1;

    if (!combines) selected = apart ? character : `${selected}${character}`;

    apart = combines;
  }

  return selected;
}

function isShown(member: string): boolean {
  let selected = selectedOf(member);
  const [, alternatives] = ALTERNATIVES.exec(selected) ?? [];

  if (alternatives !== undefined) return membersOf(alternatives).every((each) => isShown(each));

  for (let before = ""; before !== selected;) {
    before = selected;
    selected = selected.replaceAll(/\([^()]*\)/gu, "");
  }

  return VISIBLE_MEMBER.test(selected);
}

function takesAnyOf(context: Context, selector: Node | undefined): boolean {
  const text = selector === undefined ? null : selectorText(context, selector);

  if (text === null || text.startsWith("text=") || VISIBLE_ALL.test(text)) return false;

  const members = membersOf(text);

  return (members.length > 1 || GROUPED.test(text)) && !members.every((member) => isShown(member));
}

function property(context: Context, node: Node | undefined, key: string): string | null {
  const object = node === undefined ? null : resolved(context, node);

  if (object?.type !== "ObjectExpression") return null;

  const found = object.properties.find((each) => keyOf(each) === key);

  if (found?.type !== "Property") return null;

  const value = resolved(context, found.value);

  return value.type === "Literal" ? String(value.value) : null;
}

function returnedBy(context: Context, callee: Node): Node | null {
  const made = callee.type === "Identifier" ? resolved(context, callee) : null;
  const run = made === null || !isFunction(made) ? null : made.body;

  if (run === null) return null;
  if (run.type !== "BlockStatement") return run;

  const last = run.body.at(-1);

  return last?.type === "ReturnStatement" ? last.argument : null;
}

function heldBy(context: Context, node: Node): Node | null {
  if (node.type !== "Identifier") return null;

  return definitionOf(context, node) === null ? null : initOf(context, node);
}

function matchesHidden(context: Context, node: Node | null, depth = MAX_DEPTH): boolean {
  if (node === null || depth === 0) return false;

  const bare = unwrapped(node);

  if (bare.type === "Identifier") {
    return matchesHidden(context, heldBy(context, bare), depth - 1);
  }

  if (bare.type !== "CallExpression") return false;

  const method = methodOf(bare);
  const [first] = bare.arguments;

  if (method === "filter" && property(context, first, "visible") === "true") return false;

  if (method === "locator" && first !== undefined) {
    const text = selectorText(context, first);

    return (
      text !== null &&
      !VISIBLE_ALL.test(text) &&
      !membersOf(text).every((member) => isShown(member))
    );
  }

  return matchesHidden(context, receiverOf(bare), depth - 1);
}

function listedWithin(context: Context, node: Node | null, depth = MAX_DEPTH): boolean {
  if (node === null || depth === 0) return false;

  const bare = unwrapped(node);
  const next = (inner: Node | null | undefined): boolean =>
    listedWithin(context, inner ?? null, depth - 1);

  if (bare.type === "Identifier") return next(heldBy(context, bare));
  if (bare.type !== "CallExpression") return false;

  const method = methodOf(bare);
  const [first] = bare.arguments;

  if (method === null) return next(returnedBy(context, bare.callee));
  if (method === "filter" && property(context, first, "visible") === "true") return false;
  if (method === "locator" && takesAnyOf(context, first)) return true;
  if (method === "or") {
    const sides = [receiverOf(bare), first ?? null];

    return (
      sides.some((side) => next(side)) ||
      sides.every((side) => matchesHidden(context, side, depth - 1))
    );
  }

  return next(receiverOf(bare));
}

function asksPresence(call: Call): boolean {
  const { parent } = call;
  const owner = parent.type === "CallExpression" ? parent.parent : null;

  return (
    owner?.type === "MemberExpression" &&
    owner.property.type === "Identifier" &&
    PRESENCE_MATCHERS.has(owner.property.name)
  );
}

function waitsForPresence(context: Context, call: Call): boolean {
  const { parent } = call;

  if (parent.type !== "MemberExpression" || parent.parent.type !== "CallExpression") return false;

  const state = property(context, parent.parent.arguments[0], "state");

  return PRESENCE.has(state ?? "");
}

export function takesFirstOfList(context: Context, call: Call): boolean {
  const method = methodOf(call);
  const [first, second] = call.arguments;

  if (method === "waitForSelector") {
    const state = property(context, second, "state");

    return takesAnyOf(context, first) && !PRESENCE.has(state ?? "");
  }

  const takesOne =
    method === "first" || (method === "nth" && first?.type === "Literal" && first.value === 0);

  return (
    takesOne &&
    listedWithin(context, receiverOf(call)) &&
    !asksPresence(call) &&
    !waitsForPresence(context, call)
  );
}
