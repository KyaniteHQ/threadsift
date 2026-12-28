import { posix } from "node:path";

import { z } from "zod";

import { asShell } from "./shell-view.ts";
import type { Automation } from "./workflow-files.ts";

type Scripts = Automation["scripts"];

export interface Program {
  readonly path: string;
  readonly before: string;
  readonly words: ReadonlyArray<string>;
}

const MAX_DEPTH = 3;
const PROGRAM =
  /\b(?<path>(?:bot|smoke|tools)\/[\w./-]+\.(?:js|mjs|sh|ts))\b["']?(?<words>[^\n;&|]*)|\bpnpm (?:run )?(?<script>[\w:-]+)|\b(?<browser>playwright test)\b/gu;
const IMPORTED = /\bfrom "(?<path>\.{1,2}\/[^"]+\.ts)"/gu;
const ManifestSchema = z.object({ scripts: z.record(z.string(), z.string()).default({}) });

const read = new WeakMap<Scripts, Readonly<Record<string, string>>>();

function packageScripts(scripts: Scripts): Readonly<Record<string, string>> {
  const known =
    read.get(scripts) ??
    ManifestSchema.parse(JSON.parse(scripts.get("package.json") ?? "{}")).scripts;

  read.set(scripts, known);

  return known;
}

export function programsIn(
  scripts: Scripts,
  text: string,
  depth = MAX_DEPTH,
): ReadonlyArray<Program> {
  return Array.from(text.matchAll(PROGRAM)).flatMap(({ index, groups }) => {
    const before = text.slice(0, index);
    const command = packageScripts(scripts)[groups?.["script"] ?? ""];

    if (command !== undefined) {
      return depth === 0
        ? []
        : programsIn(scripts, command, depth - 1).map((program) =>
            Object.assign(program, { before: before + program.before }),
          );
    }

    const path = groups?.["browser"] === undefined ? groups?.["path"] : "playwright.config.ts";

    if (path === undefined) return [];

    const words = (groups?.["words"] ?? "").match(/"[^"]*"|'[^']*'|[^\s"')]+/gu) ?? [];

    return [{ path, before, words: words.map((word) => word.replaceAll(/["']/gu, "")) }];
  });
}

export function modulesFrom(scripts: Scripts, entry: string): ReadonlyArray<string> {
  const paths = new Set([entry]);

  for (const path of paths) {
    for (const { groups } of (scripts.get(path) ?? "").matchAll(IMPORTED)) {
      const imported = posix.join(posix.dirname(path), groups?.["path"] ?? "");

      if (scripts.has(imported)) paths.add(imported);
    }
  }

  return [...paths].map((path) => scripts.get(path) ?? "");
}

export function reachedBy(scripts: Scripts, text: string, depth = MAX_DEPTH): string {
  const reached = programsIn(scripts, text).map(({ path }) => {
    if (!path.endsWith(".sh")) return modulesFrom(scripts, path).join("\n");

    const script = scripts.get(path) ?? "";

    return depth === 0 ? script : reachedBy(scripts, script, depth - 1);
  });

  return [text, ...reached].join("\n");
}

function withArguments(script: string, words: ReadonlyArray<string>): string {
  return script.replaceAll(
    /\$(?:(?<plain>[1-9])|\{(?<braced>[1-9])(?::[^}]*)?\})/gu,
    (all: string, plain?: string, braced?: string) =>
      words[Number(plain ?? braced ?? "0") - 1] ?? all,
  );
}

export function inlined(scripts: Scripts, text: string, depth = MAX_DEPTH): string {
  const bodyOf = ({ path, words }: Program): string => {
    if (!path.endsWith(".sh")) return asShell(modulesFrom(scripts, path).join("\n"));

    const body = withArguments(scripts.get(path) ?? "", words);

    return depth === 0 ? body : inlined(scripts, body, depth - 1);
  };

  return text
    .split("\n")
    .flatMap((line) =>
      programsIn(scripts, line)
        .map((program) => bodyOf(program))
        .concat(line),
    )
    .join("\n");
}
