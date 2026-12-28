import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { CALLED, declarationIn, importedFrom, textOf } from "./called-source.ts";
import { sourceFileOf } from "./value-imports.ts";

const TOKEN =
  /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}]/gu;
const TRIES = /\btry\s*\{/gu;
const HANDLED = /^\s*catch\b/u;
const ASYNC = /^(?:export )?(?:async function|const \w+ = async)\b/u;
const FILE_MODULES = /import\s+\{(?<names>[^}]*)\}\s*from\s+["']node:(?:fs|child_process)["']/gu;
const WHOLE_MODULES =
  /import\s+(?:\*\s+as\s+)?(?<name>\w+)\s+from\s+["']node:(?:fs|child_process)["']/gu;
const KILLS = /\bprocess\.kill\(/u;

function closingBrace(source: string, from: number): number {
  let open = 0;

  TOKEN.lastIndex = from;

  for (let match = TOKEN.exec(source); match !== null; match = TOKEN.exec(source)) {
    if (match[0] === "{") open += 1;
    if (match[0] === "}") open -= 1;
    if (open === 0 && match[0] === "}") return match.index;
  }

  return source.length;
}

function withoutGuarded(source: string): string {
  let shown = source;

  for (const { index, 0: opening } of source.matchAll(TRIES)) {
    const start = index + opening.length - 1;
    const end = closingBrace(source, start);

    if (HANDLED.test(source.slice(end + 1))) {
      shown = shown.slice(0, start + 1) + " ".repeat(end - start - 1) + shown.slice(end);
    }
  }

  return shown;
}

function fileCallsOf(text: string): RegExp | null {
  const named = Array.from(text.matchAll(FILE_MODULES), ({ groups }) =>
    (groups?.["names"] ?? "").split(",").flatMap((member) => {
      const [name = "", local = name] = member.trim().split(/\s+as\s+/u);

      return name.endsWith("Sync") ? [local] : [];
    }),
  ).flat();
  const whole = Array.from(
    text.matchAll(WHOLE_MODULES),
    ({ groups }) => String.raw`${groups?.["name"] ?? ""}\.\w+Sync`,
  );
  const calls = [...named, ...whole];

  return calls.length === 0
    ? null
    : new RegExp(String.raw`(?<![.\w$])(?:${calls.join("|")})\(`, "u");
}

function works(file: string, name: string, seen: Set<string>): boolean {
  const key = `${file}#${name}`;

  if (seen.has(key)) return false;

  seen.add(key);

  const text = textOf(file);
  const own = declarationIn(text, name);

  if (own === null) {
    const imported = importedFrom(file, text, name);

    return imported !== null && works(imported[0], imported[1], seen);
  }
  if (ASYNC.test(own)) return false;

  const shown = withoutGuarded(own);

  if (KILLS.test(shown) || fileCallsOf(text)?.test(shown) === true) return true;

  return [...shown.matchAll(CALLED)].some(([, called = ""]) => works(file, called, seen));
}

export function importedDoesFileWork(context: Context, callee: ESTree.Node): boolean {
  if (callee.type !== "Identifier") return false;

  const { node, parent } = definitionOf(context, callee) ?? { node: null, parent: null };

  if (parent?.type !== "ImportDeclaration" || node?.type !== "ImportSpecifier") return false;
  if (!parent.source.value.startsWith(".") || node.imported.type !== "Identifier") return false;

  const file = sourceFileOf(context.filename, parent.source.value);

  return file !== null && works(file, node.imported.name, new Set());
}
