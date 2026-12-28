import { readFileSync, statSync } from "node:fs";

import type { Context, ESTree } from "@oxlint/plugins";

import { sourceFileOf } from "./value-imports.ts";

const MAX_VISITS = 200;

export const CALLED = /(?<![.\w$])([A-Za-z_$][\w$]*)(?:\.\w+)?\(/gu;

const IMPORTED = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s+["']([^"']+)["']/gu;

interface Read {
  readonly mtimeMs: number;
  readonly text: string;
}

const files = new Map<string, Read>();

export function textOf(file: string): string {
  const { mtimeMs } = statSync(file);
  const known = files.get(file);

  if (known?.mtimeMs === mtimeMs) return known.text;

  const text = readFileSync(file, "utf8");

  files.set(file, { mtimeMs, text });

  return text;
}

export function declarationIn(text: string, name: string): string | null {
  const start = new RegExp(
    String.raw`^(?:export )?(?:async )?(?:function|const|class) ${name.replaceAll("$", String.raw`\$`)}\b`,
    "mu",
  ).exec(text);

  if (start === null) return null;

  const rest = text.slice(start.index);
  const end = /\n(?=[^\s})\]])/u.exec(rest);

  return end === null ? rest : rest.slice(0, end.index);
}

export function importedFrom(
  file: string,
  text: string,
  name: string,
): readonly [string, string] | null {
  for (const [, names = "", specifier = ""] of text.matchAll(IMPORTED)) {
    for (const member of names.split(",")) {
      const [original = "", local = original] = member.trim().split(/\s+as\s+/u);

      if (local === name) {
        const target = sourceFileOf(file, specifier);

        return target === null ? null : [target, original];
      }
    }
  }

  return null;
}

function reaches(
  file: string,
  text: string,
  name: string,
  wanted: RegExp,
  seen: Set<string>,
): boolean {
  const key = `${file}#${name}`;

  if (seen.has(key) || seen.size > MAX_VISITS) return false;

  seen.add(key);

  const own = declarationIn(text, name);

  if (own !== null) return sourceReaches(file, own, wanted, seen, text);

  const imported = importedFrom(file, text, name);

  return imported !== null && reaches(imported[0], textOf(imported[0]), imported[1], wanted, seen);
}

function sourceReaches(
  file: string,
  source: string,
  wanted: RegExp,
  seen: Set<string>,
  text: string,
): boolean {
  if (wanted.test(source)) return true;

  return [...source.matchAll(CALLED)].some(([, name = ""]) =>
    reaches(file, text, name, wanted, seen),
  );
}

export function nodeReaches(context: Context, node: ESTree.Node, wanted: RegExp): boolean {
  const { sourceCode } = context;

  return sourceReaches(
    context.filename,
    sourceCode.getText(node),
    wanted,
    new Set(),
    sourceCode.getText(),
  );
}
