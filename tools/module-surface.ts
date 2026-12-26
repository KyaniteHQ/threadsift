import { readFileSync } from "node:fs";
import { join } from "node:path";

import { readRepository } from "./doc-lines.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import { layout, moduleOf, resolveSpecifier } from "./oxlint/threadsift/shared/core-layout.ts";

const NAMED_IMPORT =
  /\b(?:import|export) (?<typed>type )?\{(?<names>[^}]*)\} from "(?<specifier>[^"]+)"/gu;

const LOADED = /\bimport\("(?<specifier>[^"]+)"\)/gu;

const ROUTE = /\bmethod: "(?<method>[a-z]+)",\s+path: "(?<path>[^"]+)"/gu;

type Uses = Map<string, Map<string, Set<string>>>;

const { files } = readRepository();
const sources = [...files].filter((path) => /\.tsx?$/u.test(path)).toSorted();
const texts = new Map(
  sources.map((path) => [path, readFileSync(join(REPOSITORY_ROOT, path), "utf8")]),
);

function userOf(path: string): string {
  if (path.startsWith("src/")) return moduleOf(path) ?? "schema";

  return path.startsWith("test/") ? path : (path.split("/")[0] ?? path);
}

function importsOf(path: string): ReadonlyArray<Readonly<{ target: string; name: string }>> {
  const text = texts.get(path) ?? "";

  const named = Array.from(text.matchAll(NAMED_IMPORT), ({ groups }) =>
    (groups?.["names"] ?? "")
      .split(",")
      .map((name) => name.trim().replace(/ as .*$/u, ""))
      .filter((name) => name !== "")
      .map((name) => ({
        specifier: groups?.["specifier"] ?? "",
        name: groups?.["typed"] === undefined ? name : `type ${name}`,
      })),
  ).flat();

  const loaded = Array.from(text.matchAll(LOADED), ({ groups }) => ({
    specifier: groups?.["specifier"] ?? "",
    name: "the whole file",
  }));

  return [...named, ...loaded].flatMap(({ specifier, name }) => {
    const target = resolveSpecifier(path, specifier);

    return target === null ? [] : [{ target, name }];
  });
}

function usesOf(module: string, isUser: (path: string) => boolean): Uses {
  const uses: Uses = new Map();

  for (const path of sources) {
    if (!isUser(path) || userOf(path) === module) continue;

    for (const { target, name } of importsOf(path)) {
      if (moduleOf(target) !== module) continue;

      const names = uses.get(target) ?? new Map<string, Set<string>>();

      uses.set(target, names);
      names.set(name, (names.get(name) ?? new Set()).add(userOf(path)));
    }
  }

  return uses;
}

function usesText(uses: Uses): ReadonlyArray<string> {
  return [...uses.entries()]
    .toSorted(([one], [other]) => one.localeCompare(other))
    .flatMap(([file, names]) =>
      [`  ${file}`].concat(
        Array.from(names, ([name, users]) => `    ${name}: ${[...users].toSorted().join(", ")}`),
      ),
    );
}

function writes(module: string, owner: string): boolean {
  return moduleOf(owner.endsWith("/") ? `${owner}index.ts` : owner) === module;
}

function tablesText(module: string): ReadonlyArray<string> {
  return Object.entries(layout.tableOwners)
    .filter(([, owners]) => owners.some((owner) => writes(module, owner)))
    .map(([table, owners]) => {
      const others = owners.filter((owner) => !writes(module, owner));
      const readers = layout.tableReaders[table] ?? [];

      return `  ${table}: read by ${readers.length === 0 ? "no other module" : readers.join(", ")}${others.length === 0 ? "" : `; also written by ${others.join(", ")}`}`;
    });
}

function routesText(module: string): ReadonlyArray<string> {
  return sources
    .filter((path) => path.startsWith("src/") && moduleOf(path) === module)
    .flatMap((path) =>
      Array.from(
        (texts.get(path) ?? "").matchAll(ROUTE),
        ({ groups }) => `  ${(groups?.["method"] ?? "").toUpperCase()} ${groups?.["path"] ?? ""}`,
      ),
    );
}

function section(title: string, lines: ReadonlyArray<string>): string {
  return `${title}\n${lines.length === 0 ? "  none" : lines.join("\n")}\n`;
}

const module = process.argv[2] ?? "";

if (!sources.some((path) => path.startsWith("src/") && moduleOf(path) === module)) {
  process.stderr.write(
    `Name one module: ${layout.order.filter((name) => name !== "schema").join(", ")}, http or targets\n`,
  );
  process.exit(1);
}

const offered = usesOf(module, (path) => !path.startsWith("test/"));

const testedInside = new Map(
  [...usesOf(module, (path) => path.startsWith("test/"))].flatMap(([file, names]) => {
    const inner = new Map([...names].filter(([name]) => offered.get(file)?.has(name) !== true));

    return inner.size === 0 ? [] : [[file, inner] as const];
  }),
);

process.stdout.write(
  [
    section("Names that other code imports", usesText(offered)),
    section("Names that only tests import", usesText(testedInside)),
    section("Routes", routesText(module)),
    section("Tables it writes", tablesText(module)),
  ].join("\n"),
);
