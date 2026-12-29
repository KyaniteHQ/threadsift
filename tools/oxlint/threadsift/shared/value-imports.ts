import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { REPOSITORY_ROOT, repositoryPath } from "./bindings.ts";
import { resolveSpecifier } from "./core-layout.ts";

interface Imported {
  readonly specifier: string;
  readonly target: string | null;
}

interface Scanned {
  readonly imports: ReadonlyArray<Imported>;
  readonly mtimeMs: number;
}

interface ServerReach {
  readonly files: ReadonlyArray<string>;
  readonly module: string;
}

const STATEMENT_FROM =
  /(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^;"']*?)\s*from\s+["']([^"']+)["']/gu;

const STATEMENT_BARE = /(?:^|\n)\s*import\s*["']([^"']+)["']/gu;

const DYNAMIC = /import\(\s*["']([^"']+)["']\s*\)/gu;

const SOURCE_FILE = /\.(?:ts|tsx|mts)$/u;

const scanned = new Map<string, Scanned>();

function isTypeOnlyList(names: string): boolean {
  const trimmed = names.trim();

  if (!trimmed.startsWith("{")) return false;

  const members = trimmed
    .slice(1, trimmed.lastIndexOf("}"))
    .split(",")
    .map((member) => member.trim())
    .filter((member) => member !== "");

  return members.every((member) => member.startsWith("type "));
}

function valueSpecifiersOf(text: string): Array<string> {
  const found: Array<string> = [];

  for (const [, typeOnly, names = "", specifier = ""] of text.matchAll(STATEMENT_FROM)) {
    if (typeOnly === undefined && !isTypeOnlyList(names)) found.push(specifier);
  }

  for (const pattern of [STATEMENT_BARE, DYNAMIC]) {
    for (const [, specifier = ""] of text.matchAll(pattern)) found.push(specifier);
  }

  return found;
}

function importsOf(file: string): ReadonlyArray<Imported> {
  const { mtimeMs } = statSync(file);
  const known = scanned.get(file);

  if (known?.mtimeMs === mtimeMs) return known.imports;

  const imports = valueSpecifiersOf(readFileSync(file, "utf8")).map((specifier) => ({
    specifier,
    target: targetOf(file, specifier),
  }));

  scanned.set(file, { imports, mtimeMs });

  return imports;
}

function isSourceFile(path: string): boolean {
  return SOURCE_FILE.test(path) && statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function targetOf(from: string, specifier: string): string | null {
  const resolved = resolveSpecifier(repositoryPath(from), specifier);

  return resolved === null ? null : resolve(REPOSITORY_ROOT, resolved);
}

export function sourceFileOf(from: string, specifier: string): string | null {
  const target = targetOf(from, specifier);

  return target !== null && isSourceFile(target) ? target : null;
}

export function isForbidden(forbidden: ReadonlyArray<RegExp>, specifier: string): boolean {
  return forbidden.some((pattern) => pattern.test(specifier));
}

export function serverReach(start: string, forbidden: ReadonlyArray<RegExp>): ServerReach | null {
  const parents = new Map<string, string | null>([[start, null]]);
  const queue = [start];

  for (const file of queue) {
    for (const { specifier, target } of importsOf(file)) {
      if (isForbidden(forbidden, specifier)) {
        return { files: pathTo(parents, file), module: specifier };
      }

      if (target !== null && !parents.has(target) && isSourceFile(target)) {
        parents.set(target, file);
        queue.push(target);
      }
    }
  }

  return null;
}

function pathTo(parents: ReadonlyMap<string, string | null>, end: string): Array<string> {
  const files: Array<string> = [];

  for (
    let at: string | null | undefined = end;
    at !== null && at !== undefined;
    at = parents.get(at)
  ) {
    files.unshift(at);
  }

  return files;
}
