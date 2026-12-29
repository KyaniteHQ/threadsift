import { globSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));

export function repositoryPath(file: string): string {
  return relative(REPOSITORY_ROOT, file).split(sep).join(posix.sep);
}

export function textAt(path: string, root = REPOSITORY_ROOT): string {
  return readFileSync(join(root, path), "utf8");
}

export function textsAt(pattern: string, root = REPOSITORY_ROOT): ReadonlyMap<string, string> {
  return new Map(
    globSync(pattern, { cwd: root })
      .toSorted()
      .map((path) => [path, textAt(path, root)]),
  );
}

export const escapeRegExp = (text: string): string =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
