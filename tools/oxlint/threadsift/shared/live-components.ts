import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { isReference } from "./values.ts";

const TAG = /<([A-Za-z][\w.]*)((?:[^<>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)>/gu;
const LIVE = /\brole=[^ ]*(?:.*\?.*)?"(?:alert|status|log)"|\baria-live=/su;
const FIELD =
  /<(?:input|select|textarea)\b|\brole="(?:combobox|listbox|radiogroup|searchbox|slider|spinbutton|textbox)"/u;
const MAX_DEPTH = 3;

const sources = new Map<string, string>();

function sourceOf(path: string): string {
  const held = sources.get(path);

  if (held !== undefined) return held;

  const text = existsSync(path) ? readFileSync(path, "utf8") : "";

  sources.set(path, text);

  return text;
}

function bodyOf(source: string, name: string): string | null {
  const start = source.search(new RegExp(String.raw`\b(?:function|const) ${name}\b`, "u"));

  if (start < 0) return null;

  const length = source.slice(start).search(/\n[)}];?(?:\n|$)/u);

  return source.slice(start, length < 0 ? undefined : start + length);
}

function speaksOwnId(source: string, name: string, depth = 0): boolean {
  const body = depth > MAX_DEPTH ? null : bodyOf(source, name);

  if (body === null) return false;

  return [...body.matchAll(TAG)].some(
    ([, tag = "", attributes = ""]) =>
      /\bid=\{id\}/u.test(attributes) &&
      (tag === "output" || LIVE.test(attributes) || speaksOwnId(source, tag, depth + 1)),
  );
}

interface Component {
  readonly source: string;
  readonly name: string;
}

function componentOf(context: Context, element: ESTree.JSXElement): Component | null {
  const { name } = element.openingElement;

  if (name.type !== "JSXIdentifier" || !/^[A-Z]/u.test(name.name)) return null;

  let scope = context.sourceCode.getScope(element);

  while (scope.upper !== null && !scope.set.has(name.name)) scope = scope.upper;

  const [definition] = scope.set.get(name.name)?.defs ?? [];

  if (definition?.type === "FunctionName" || definition?.type === "Variable") {
    return { source: context.sourceCode.text, name: name.name };
  }

  if (
    definition?.type !== "ImportBinding" ||
    definition.node.type !== "ImportSpecifier" ||
    definition.parent?.type !== "ImportDeclaration" ||
    !definition.parent.source.value.startsWith(".")
  ) {
    return null;
  }

  const { imported } = definition.node;

  return {
    source: sourceOf(resolve(dirname(context.filename), definition.parent.source.value)),
    name: imported.type === "Identifier" ? imported.name : imported.value,
  };
}

export function isLiveComponent(context: Context, element: ESTree.JSXElement): boolean {
  const component = componentOf(context, element);

  return component !== null && speaksOwnId(component.source, component.name);
}

export function holdsField(context: Context, element: ESTree.JSXElement): boolean {
  const component = componentOf(context, element);
  const markup =
    component === null
      ? context.sourceCode.getText(element.openingElement)
      : bodyOf(component.source, component.name);

  return FIELD.test(markup ?? "");
}

export function originOf(context: Context, node: ESTree.Node): ESTree.Node | null {
  if (!isReference(node)) return null;

  return definitionOf(context, node)?.node ?? null;
}
