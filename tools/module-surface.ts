import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import type { Ports } from "../src/core/kernel/ports.ts";
import type { LogRecovery } from "../src/features/access/core/log-recovery.ts";
import { createApp } from "../src/http/app.ts";
import { registerRoutes } from "../src/http/routes.ts";
import { readRepository } from "./doc-lines.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import { layout, moduleOf, resolveSpecifier } from "./oxlint/threadsift/shared/core-layout.ts";

const NAMED_IMPORT =
  /\b(?:import|export) (?<typed>type )?\{(?<names>[^}]*)\} from "(?<specifier>[^"]+)"/gu;

const LOADED = /\bimport\(\s*"(?<specifier>[^"]+)"/gu;

const JOB_KIND = /\bdefine(?:Item)?Job\(\s*"(?<kind>[^"]+)"/gu;

const TABLE = /\bexport const (?<table>\w+) = \w+\(\s*"(?<name>[^"]+)"/gu;

const FILE_KEYS = "src/core/contract/file-keys.ts";

const SCHEMA_FOLDER = "src/core/schema/";

const MIGRATIONS = join(REPOSITORY_ROOT, "migrations");

const TriggersSchema = z.array(z.object({ name: z.string(), table: z.string() }));

const CONFIG_ONLY = { config: { publicOrigin: null, demoMode: false } };

const RESET_CODE_IN_LOG: LogRecovery = {
  request: () => ({ kind: "recent", nextAt: 0 }),
  live: () => [],
  admits: () => false,
  openActivation: () => 0,
  activationGuard: () => null,
  closeActivation: () => {},
};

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

function ownedTables(module: string) {
  return Object.entries(layout.tableOwners).filter(([, owners]) =>
    owners.some((owner) => writes(module, owner)),
  );
}

const definitions = new Map(
  sources
    .filter((path) => path.startsWith(SCHEMA_FOLDER))
    .flatMap((path) =>
      Array.from(
        (texts.get(path) ?? "").matchAll(TABLE),
        ({ groups }) => [groups?.["table"] ?? "", { path, name: groups?.["name"] ?? "" }] as const,
      ),
    ),
);

function tablesText(module: string): ReadonlyArray<string> {
  return ownedTables(module).map(([table, owners]) => {
    const others = owners.filter((owner) => !writes(module, owner));
    const readers = layout.tableReaders[table] ?? [];

    return `  ${table} (${definitions.get(table)?.path ?? SCHEMA_FOLDER}): read by ${readers.length === 0 ? "no other module" : readers.join(", ")}${others.length === 0 ? "" : `; also written by ${others.join(", ")}`}`;
  });
}

function unnamedWritesText(module: string): ReadonlyArray<string> {
  return layout.unnamedTableWrites.flatMap((path) =>
    moduleOf(path) === module ? [`  ${path}: writes to tables that it is given`] : [],
  );
}

function migratedTriggers(): ReadonlyArray<Readonly<{ name: string; table: string }>> {
  using database = new DatabaseSync(":memory:");

  for (const name of readdirSync(MIGRATIONS).toSorted()) {
    if (name.endsWith(".sql")) database.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
  }

  return TriggersSchema.parse(
    database
      .prepare(
        "select name, tbl_name as \"table\" from sqlite_master where type = 'trigger' order by name",
      )
      .all(),
  );
}

function triggersText(module: string): ReadonlyArray<string> {
  const triggers = Map.groupBy(migratedTriggers(), ({ table }) => table);

  return ownedTables(module).flatMap(([table]) => {
    const name = definitions.get(table)?.name ?? "";
    const own = (triggers.get(name) ?? []).map((trigger) => trigger.name);
    const sourceTables = layout.triggerWrites[name];

    const lines = own.length === 0 ? [] : [`  ${table}: ${own.join(", ")}`];

    if (sourceTables !== undefined) {
      lines.push(`  ${table} is written by triggers on ${sourceTables.join(", ")}`);
    }

    return lines;
  });
}

function ownSources(module: string): ReadonlyArray<string> {
  return sources.filter((path) => path.startsWith("src/") && moduleOf(path) === module);
}

function jobsText(module: string): ReadonlyArray<string> {
  return ownSources(module).flatMap((path) =>
    Array.from(
      (texts.get(path) ?? "").matchAll(JOB_KIND),
      ({ groups }) => `  ${groups?.["kind"] ?? ""}: ${path}`,
    ),
  );
}

function fileNamesText(module: string): ReadonlyArray<string> {
  return ownSources(module).flatMap((path) => {
    const names = importsOf(path).flatMap(({ target, name }) =>
      target === FILE_KEYS && !name.startsWith("type ") ? [name] : [],
    );

    return names.length === 0 ? [] : [`  ${path}: ${names.join(", ")}`];
  });
}

function isPorts(ports: object): ports is Ports {
  return "config" in ports;
}

function keyOf({ method, path }: Readonly<{ method: string; path: string }>): string {
  return `${method} ${path}`;
}

function registeredBy(stack: string): string {
  const path = /\/(?<path>src\/(?:features|core)\/[^:]+):/u.exec(stack)?.groups?.["path"];

  return (path === undefined ? null : moduleOf(path)) ?? "http";
}

function routesText(module: string): ReadonlyArray<string> {
  if (!isPorts(CONFIG_ONLY)) return [];

  const app = new OpenAPIHono();
  const registrars = new Map<string, string>();

  Error.stackTraceLimit = 50;
  app.routes.push = (...routes) => {
    for (const route of routes) registrars.set(keyOf(route), registeredBy(new Error().stack ?? ""));

    return Array.prototype.push.apply(app.routes, routes);
  };
  registerRoutes(app, CONFIG_ONLY, RESET_CODE_IN_LOG);

  const served = new Set(createApp(CONFIG_ONLY, RESET_CODE_IN_LOG).routes.map(keyOf));

  return [...served].flatMap((key) =>
    !key.endsWith("*") && (registrars.get(key) ?? "http") === module ? [`  ${key}`] : [],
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
    section("Kinds of job it runs", jobsText(module)),
    section("Tables it writes, with the file that defines the stored columns", [
      ...tablesText(module),
      ...unnamedWritesText(module),
    ]),
    section("Database triggers on its tables", triggersText(module)),
    section(`Names of stored files it uses, from ${FILE_KEYS}`, fileNamesText(module)),
  ].join("\n"),
);
