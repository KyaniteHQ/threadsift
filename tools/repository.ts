import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const LIST_MS = 30_000;

export const REPOSITORY_ROOT = fileURLToPath(new URL("../", import.meta.url));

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

export function listedFiles(...options: ReadonlyArray<string>): ReadonlyArray<string> {
  return execFileSync("git", ["ls-files", ...options, "-z"], {
    cwd: REPOSITORY_ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: LIST_MS,
  })
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(REPOSITORY_ROOT, path)));
}

export const repositoryFiles = (): ReadonlyArray<string> =>
  listedFiles("--cached", "--others", "--exclude-standard");

export const escapeRegExp = (text: string): string =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
