import { readFileSync } from "node:fs";
import { join } from "node:path";

import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { readRepository } from "./doc-lines.ts";
import { importCycles } from "./import-cycles.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import {
  FEATURES,
  isMisplaced,
  layout,
  moduleFolder,
  moduleOf,
  ownsTable,
  placeOf,
  readsTable,
  resolveSpecifier,
} from "./oxlint/threadsift/shared/core-layout.ts";
import type { Place } from "./oxlint/threadsift/shared/core-layout.ts";
import { WEB_DOORS, WEB_FOLDERS, webFolderOf } from "./oxlint/threadsift/shared/web-layout.ts";

const repository = readRepository();
const failures: Array<string> = [];
const modules = [...layout.coreModules, ...FEATURES];
const places = new Map<string, Place>();

for (const path of repository.files) {
  const place = placeOf(path);

  if (place !== null) places.set(path, place);
}

function pathsOfSide(sideKinds: ReadonlyArray<Place["kind"]>): Map<string, Array<string>> {
  const byName = new Map<string, Array<string>>();

  for (const [path, place] of places) {
    if (sideKinds.includes(place.kind)) {
      byName.set(place.name, [...(byName.get(place.name) ?? []), path]);
    }
  }

  return byName;
}

function checkPlaces(): void {
  for (const path of repository.files) {
    if (isMisplaced(path)) {
      failures.push(
        `${path} sits where the layout has no place for it; move it into a folder of src/core that order in tools/core-layout.json lists, directly into src/http, or into the core or http folder of a feature that order lists, under src/features`,
      );
    }
  }

  const withCore = new Set<string | null>();

  for (const { kind, feature } of places.values()) {
    if (kind === "featureCore" || kind === "coreModule") withCore.add(feature);
  }

  for (const module of modules) {
    if (!withCore.has(module)) {
      failures.push(`order lists ${module}, and ${moduleFolder(module)} holds no file`);
    }
  }

  for (const [side, kinds] of [
    ["core", ["base", "coreModule", "featureCore"]],
    ["http", ["sharedHttp", "routeList", "featureHttp"]],
  ] as const) {
    for (const [name, paths] of pathsOfSide(kinds)) {
      if (paths.length > 1) {
        failures.push(
          `${name} is on the ${side} side more than once (${paths.join(", ")}); a basename is unique within each side`,
        );
      }
    }
  }
}

const SCHEMA_IMPORT =
  /\b(?:import|export) (?:type )?\{(?<names>[^}]*)\} from "[^"]*\/schema\/[^"]+"/gu;

const ModuleExports = z.record(z.string(), z.unknown());

function tableImports(path: string): ReadonlyArray<string> {
  const text = readFileSync(join(REPOSITORY_ROOT, path), "utf8");

  return Array.from(text.matchAll(SCHEMA_IMPORT), ({ groups }) =>
    (groups?.["names"] ?? "")
      .split(",")
      .map((name) => name.trim().replaceAll(/^type | as .*$/gu, "")),
  ).flat();
}

function checkTableReaders(): void {
  const readBy = new Set(
    [...repository.files]
      .filter((path) => path.startsWith("src/") && path.endsWith(".ts"))
      .flatMap((path) => tableImports(path).map((table) => `${table} ${String(moduleOf(path))}`)),
  );

  for (const [table, readers] of Object.entries(layout.tableReaders)) {
    for (const reader of readers) {
      if (!readBy.has(`${table} ${reader}`)) {
        failures.push(
          `tableReaders lists ${reader} for ${table}, and it imports no such table; remove it`,
        );
      }
    }
  }
}

function checkOwner(table: string, owner: string): void {
  const written = [...repository.files].some((path) => ownsTable([owner], path));

  if (!owner.startsWith("src/") || !written) {
    failures.push(`tableOwners lists ${owner} for ${table}, and no module is there`);
  }
}

const TABLE_AS_TEXT = /\b(?:from|join|into|update)\s+["`]?(?<name>[a-z_]+)\b/giu;

function checkTablesAsText(tableOfName: ReadonlyMap<string, string>): void {
  for (const path of repository.files) {
    const module = moduleOf(path);

    if (module === null || !path.endsWith(".ts")) continue;

    const text = readFileSync(join(REPOSITORY_ROOT, path), "utf8");

    for (const { groups } of text.matchAll(TABLE_AS_TEXT)) {
      const table = tableOfName.get(groups?.["name"]?.toLowerCase() ?? "");

      if (table !== undefined && !readsTable(table, module)) {
        failures.push(
          `${path} names the table of ${table} as text, and tools/core-layout.json lists it neither as an owner nor as a reader; in SQL, name it with the import from src/core/schema/schema.ts; in other text, choose other words`,
        );
      }
    }
  }
}

async function checkTableOwners(): Promise<void> {
  const schema = ModuleExports.parse(await import("../src/core/schema/schema.ts"));
  const named = Object.entries(schema).flatMap(([name, table]) =>
    is(table, SQLiteTable) ? [[getTableName(table), name] as const] : [],
  );
  const tables = named.map(([, name]) => name);

  checkTablesAsText(new Map(named));

  for (const table of tables) {
    if (layout.tableOwners[table] === undefined) {
      failures.push(`${table} has no owner; list the modules that write it in tableOwners`);
    }
  }

  for (const [table, owners] of Object.entries(layout.tableOwners)) {
    if (!tables.includes(table)) {
      failures.push(`tableOwners lists ${table}, which src/core/schema/schema.ts does not export`);
    }

    for (const owner of owners) checkOwner(table, owner);
  }
}

const IMPORTED = /\bfrom "(?<specifier>\.[^"]+)"|\bimport\("(?<loaded>\.[^"]+)"\)/gu;

function importedAcrossModules(): ReadonlySet<string> {
  const crossed = new Set<string>();

  for (const path of repository.files) {
    if (!path.startsWith("src/") || !path.endsWith(".ts")) continue;

    for (const { groups } of readFileSync(join(REPOSITORY_ROOT, path), "utf8").matchAll(IMPORTED)) {
      const target = resolveSpecifier(path, groups?.["specifier"] ?? groups?.["loaded"] ?? "");
      const to = target === null ? null : placeOf(target);

      if (
        target !== null &&
        (to?.kind === "featureCore" || to?.kind === "coreModule") &&
        to.feature !== placeOf(path)?.feature
      ) {
        crossed.add(target);
      }
    }
  }

  return crossed;
}

function checkDoors(): void {
  const crossed = importedAcrossModules();

  for (const [module, names] of Object.entries(layout.doors)) {
    for (const name of names) {
      const path = `${moduleFolder(module)}/${name}`;

      if (!crossed.has(path)) {
        failures.push(`doors lists ${path}, and no other module imports it; remove the door`);
      }
    }
  }
}

function checkWebFolders(): void {
  const filled = new Set([...repository.files].map((path) => webFolderOf(path)));

  for (const folder of WEB_FOLDERS) {
    if (!filled.has(folder)) {
      failures.push(`tools/web-layout.json lists ${folder}, and web/src/${folder} holds no module`);
    }
  }
}

function checkWebDoors(): void {
  const crossed = new Set<string>();

  for (const path of repository.files) {
    const from = webFolderOf(path);

    if (from === null) continue;

    for (const { groups } of readFileSync(join(REPOSITORY_ROOT, path), "utf8").matchAll(IMPORTED)) {
      const target = resolveSpecifier(path, groups?.["specifier"] ?? groups?.["loaded"] ?? "");

      if (target !== null && webFolderOf(target) !== from) crossed.add(target);
    }
  }

  for (const [folder, names] of Object.entries(WEB_DOORS)) {
    for (const name of names) {
      const path = `web/src/${folder}/${name}`;

      if (!crossed.has(path)) {
        failures.push(`doors lists ${path}, and no other folder imports it; remove the door`);
      }
    }
  }
}

const CHECKED_FOR_CYCLES = /^(?:src|web\/src|extension\/(?:lib|entrypoints))\/.+\.tsx?$/u;

function checkCycles(): void {
  const paths = [...repository.files].filter((path) => CHECKED_FOR_CYCLES.test(path));
  const texts = new Map(
    paths.map((path) => [path, readFileSync(join(REPOSITORY_ROOT, path), "utf8")]),
  );

  for (const cycle of importCycles(texts)) {
    failures.push(`${cycle.join(" imports ")}; move what they share into a module below both`);
  }
}

function checkUnnamedWrites(): void {
  for (const path of layout.unnamedTableWrites) {
    if (!repository.files.has(path)) {
      failures.push(`unnamedTableWrites lists ${path}, and no module is there`);
    }
  }
}

checkPlaces();
checkCycles();
checkUnnamedWrites();
checkTableReaders();
checkDoors();
checkWebFolders();
checkWebDoors();
await checkTableOwners();

if (failures.length > 0) {
  process.stderr.write(
    `${failures.join("\n")}\n${failures.length} layout problems (tools/core-layout.json, tools/web-layout.json, docs/architecture/repository-layout.md)\n`,
  );
  process.exit(1);
}
