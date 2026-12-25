import { resolveSpecifier } from "./oxlint/threadsift/shared/core-layout.ts";

const IMPORT = /\b(?:from|import)\s*\(?\s*["'](?<specifier>[^"']+)["']/gu;

type Imports = ReadonlyMap<string, ReadonlyArray<string>>;

function importedBy(path: string, text: string): ReadonlyArray<string> {
  return Array.from(text.matchAll(IMPORT), ({ groups }) =>
    resolveSpecifier(path, groups?.["specifier"] ?? ""),
  ).filter((target) => target !== null);
}

function cyclesOf(imports: Imports): ReadonlyArray<ReadonlyArray<string>> {
  const cycles: Array<ReadonlyArray<string>> = [];
  const finished = new Set<string>();
  const open: Array<string> = [];

  const visit = (path: string): void => {
    if (finished.has(path)) return;

    const from = open.indexOf(path);

    if (from !== -1) {
      cycles.push([...open.slice(from), path]);

      return;
    }

    open.push(path);

    for (const target of imports.get(path) ?? []) visit(target);

    open.pop();
    finished.add(path);
  };

  for (const path of imports.keys()) visit(path);

  return cycles;
}

export function importCycles(
  texts: ReadonlyMap<string, string>,
): ReadonlyArray<ReadonlyArray<string>> {
  return cyclesOf(new Map(Array.from(texts, ([path, text]) => [path, importedBy(path, text)])));
}
