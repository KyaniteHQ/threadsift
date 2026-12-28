import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "./bindings.ts";
import { calledMethod, keyOf, propertyOf } from "./tree.ts";

type Node = ESTree.Node;

const ANSWERS: ReadonlySet<string | null> = new Set([
  "json",
  "body",
  "text",
  "html",
  "newResponse",
]);

const SETTERS: ReadonlySet<string | null> = new Set(["append", "set"]);

const HEADERS = /headers$/iu;

export function headerNameOf(property: Node): string | null {
  return property.type === "Property" ? (keyOf(property)?.toLowerCase() ?? null) : null;
}

export function valueAt(node: ESTree.ObjectExpression, name: string): Node | null {
  const property = node.properties.find((each) => headerNameOf(each) === name);

  return property?.type === "Property" ? property.value : null;
}

export type Given = "yes" | "no" | "unknown";

export function givesHeader(context: Context, node: Node | null | undefined, name: string): Given {
  if (node === null || node === undefined) return "no";

  const given = resolved(context, node);

  if (given.type !== "ObjectExpression") return "unknown";

  if (valueAt(given, name) !== null) return "yes";

  const spread = given.properties.flatMap((each) =>
    each.type === "SpreadElement" ? [givesHeader(context, each.argument, name)] : [],
  );

  return spread.find((each) => each !== "no") ?? "no";
}

export interface Answer {
  readonly body: Node | null;
  readonly status: Node | null;
  readonly headers: Node | null;
}

function withOptions(context: Context, body: Node | null, options: Node | undefined): Answer {
  const given = options === undefined ? null : resolved(context, options);

  return given?.type === "ObjectExpression"
    ? { body, status: valueAt(given, "status"), headers: valueAt(given, "headers") }
    : { body, status: null, headers: null };
}

export function answerIn(context: Context, node: Node): Answer | null {
  if (node.type === "NewExpression" && node.callee.type === "Identifier") {
    const [first, second] = node.arguments;

    return node.callee.name === "Response" ? withOptions(context, first ?? null, second) : null;
  }

  if (node.type !== "CallExpression" || !ANSWERS.has(calledMethod(node))) return null;

  const [body, status, headers] = node.arguments;

  return status !== undefined && resolved(context, status).type === "ObjectExpression"
    ? withOptions(context, body ?? null, status)
    : { body: body ?? null, status: status ?? null, headers: headers ?? null };
}

function isHeaders(node: Node): boolean {
  const name = node.type === "Identifier" ? node.name : propertyOf(node);

  return name !== null && HEADERS.test(name);
}

export function headerSetBy(call: ESTree.CallExpression): Node | null {
  const [name, value] = call.arguments;
  const { callee } = call;

  if (callee.type !== "MemberExpression" || name === undefined || value === undefined) return null;

  const method = calledMethod(call);

  return method === "header" || (SETTERS.has(method) && isHeaders(callee.object)) ? name : null;
}

export function namesHeader(context: Context, node: Node, name: string): boolean {
  const given = resolved(context, node);

  return given.type === "Literal" && String(given.value).toLowerCase() === name;
}

export function isNumber(context: Context, node: Node | null | undefined, value: number): boolean {
  if (node === null || node === undefined) return false;

  const given = resolved(context, node);

  return given.type === "Literal" && given.value === value;
}
