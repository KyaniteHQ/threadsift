import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  globSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "..");
const CONTRACT = "src/core/contract";
const BANS = /^(?:threadsift\(|eslint\(no-restricted-imports\))/u;

const ReportSchema = z.object({
  diagnostics: z.array(
    z.object({ code: z.string().default(""), filename: z.string(), message: z.string() }),
  ),
});

const FORMS = {
  import: (from: string) => `import "${from}";`,
  "import value": (from: string) => `import * as found from "${from}";\nexport const held = found;`,
  "import type": (from: string) =>
    `import type * as found from "${from}";\nexport type Found = typeof found;`,
  "export from": (from: string) => `export * from "${from}";`,
  "import()": (from: string) => `export const found = () => import("${from}");`,
  "import type()": (from: string) => `export type Found = typeof import("${from}");`,
};

type Form = keyof typeof FORMS;

const isForm = (name: string): name is Form => name in FORMS;
const EVERY_FORM = Object.keys(FORMS).filter((name) => isForm(name));

interface Probe {
  readonly file: string;
  readonly label: string;
  readonly text: string;
}

const firstModule = (folder: string): string =>
  globSync("*.ts", { cwd: join(ROOT, folder) }).toSorted()[0] ?? "";

const foldersWithModules = (root: string): ReadonlyArray<string> =>
  [
    ...new Set(
      globSync(`${root}/**/*.{ts,tsx}`, {
        cwd: ROOT,
        exclude: ["**/node_modules/**", "**/.output/**", "**/.wxt/**"],
      }).map((path) => dirname(path)),
    ),
  ].toSorted();

const serverModules = foldersWithModules("src")
  .filter((folder) => folder !== CONTRACT)
  .map((folder) => join(folder, firstModule(folder)));

const WEB = foldersWithModules("web/src").find((folder) => folder !== "web/src") ?? "web/src";
const EXTENSION = "extension/lib";
const WEB_CARRIER = "web/src/carrier.ts";
const EXTENSION_CARRIER = join(EXTENSION, "carrier.ts");
const cores = foldersWithModules("src").filter((folder) =>
  /^src\/(?:core\/\w[\w-]*|features\/[\w-]+\/core)$/u.test(folder),
);
const FEATURE = cores.find((folder) => folder.startsWith("src/features/")) ?? "src/core/kernel";
const GROUPS: Readonly<Record<string, ReadonlyArray<string>>> = {
  server: serverModules,
  web: foldersWithModules("web/src"),
  "extension/entrypoints": foldersWithModules("extension/entrypoints"),
  "extension/lib": foldersWithModules("extension/lib"),
  "src/core": cores.filter((folder) => folder.startsWith("src/core/")),
  "src/features": cores.filter((folder) => folder.startsWith("src/features/")),
};
const BROWSER = ["web", "extension/entrypoints", "extension/lib"].flatMap(
  (group) => GROUPS[group] ?? [],
);
const SERVER_MODULE = serverModules.find((path) => path.startsWith("src/http/")) ?? "";

const probes = (
  importer: string,
  targets: ReadonlyArray<string>,
  prefix = "ban",
): ReadonlyArray<Probe> =>
  targets.flatMap((target, at) =>
    EVERY_FORM.map((form, kind) => {
      const isPath = existsSync(join(ROOT, target));
      const from = isPath ? relative(importer, target) : target;

      return {
        file: join(importer, `${prefix}-${String(at)}-${String(kind)}.ts`),
        label: `${form} of ${target} in ${importer}`,
        text: FORMS[form](from),
      };
    }),
  );

const REFUSED: ReadonlyArray<Probe> = [
  ...probes(WEB, serverModules),
  ...probes(EXTENSION, serverModules),
  ...probes(FEATURE, ["node:fs", "cloudflare:workers"]),
  ...BROWSER.flatMap((folder) => probes(folder, [SERVER_MODULE], "each")),
  ...cores.flatMap((folder) => probes(folder, ["node:fs"], "each")),
  ...BROWSER.map((folder) => ({
    file: join(folder, "chain-each.ts"),
    label: `server code behind a file of the same side in ${folder}`,
    text: FORMS["export from"](
      `./${relative(folder, folder.startsWith("web/") ? WEB_CARRIER : EXTENSION_CARRIER)}`,
    ),
  })),
  ...[
    "./carrier.ts",
    ...["~", "@", "~~", "@@"].flatMap((root) => [
      `${root}/lib/carrier.ts`,
      `${root}/../${SERVER_MODULE}`,
    ]),
  ].map((from, at) => ({
    file: join(EXTENSION, `chain-${String(at)}.ts`),
    label: `server code through ${from} in ${EXTENSION}`,
    text: FORMS["export from"](from),
  })),
];

const LIST_FORMS = {
  "a named import of inArray":
    'import { inArray } from "drizzle-orm";\nexport const held = inArray;',
  "a renamed notInArray":
    'import { notInArray as without } from "drizzle-orm";\nexport const held = without;',
  "a re-export": 'export { inArray } from "drizzle-orm/sql/expressions";',
  "the SQLite expressions": 'export { notInArray } from "drizzle-orm/sqlite-core/expressions";',
  "the factory of the operators": 'export { getOperators } from "drizzle-orm";',
  "the factory of the relations": 'export { getOperators } from "drizzle-orm/relations";',
};

const lists: ReadonlyArray<Probe> = serverModules.flatMap((module) =>
  Object.entries(LIST_FORMS).map(([form, text], at) => ({
    file: join(dirname(module), `list-${String(at)}.ts`),
    label: `${form} from drizzle-orm in ${dirname(module)}`,
    text,
  })),
);

const otherOperators: ReadonlyArray<Probe> = serverModules.map((module) => ({
  file: join(dirname(module), "list-open.ts"),
  label: `another operator from drizzle-orm in ${dirname(module)}`,
  text: 'export { eq } from "drizzle-orm";',
}));

const ALLOWED = BROWSER.flatMap((importer) =>
  probes(importer, [join(CONTRACT, firstModule(CONTRACT))], "open"),
);

const PLAIN: ReadonlyArray<Probe> = [...new Set([...BROWSER, ...cores, FEATURE])].map((folder) => ({
  file: join(folder, "plain-0-0.ts"),
  label: `no import in ${folder}`,
  text: "export const found = 1;",
}));

const EVERY_PROBE = [...REFUSED, ...lists, ...ALLOWED, ...otherOperators, ...PLAIN];

const isKept = (path: string): boolean =>
  !["node_modules", ".output", "dist"].includes(basename(path));

describe("the import bans of the lint", () => {
  let copy = "";
  let refused: ReadonlySet<string> = new Set();
  let stopped: ReadonlySet<string> = new Set();

  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), "threadsift-import-bans-"));

    for (const folder of ["src", "web", "extension", "tools", "design/system"]) {
      cpSync(join(ROOT, folder), join(copy, folder), { recursive: true, filter: isKept });
    }
    for (const name of readdirSync(ROOT).filter((entry) => /\.(?:json|ts)$/u.test(entry))) {
      cpSync(join(ROOT, name), join(copy, name));
    }
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
    symlinkSync(join(ROOT, "extension/node_modules"), join(copy, "extension/node_modules"));
    for (const carrier of [WEB_CARRIER, EXTENSION_CARRIER]) {
      writeFileSync(join(copy, carrier), 'export { Hono } from "hono";\n');
    }
    for (const { file, text } of EVERY_PROBE) {
      writeFileSync(join(copy, file), `${text}\n`);
    }

    const { stdout } = spawnSync(
      join(ROOT, "node_modules/.bin/oxlint"),
      ["--format=json", ...new Set(EVERY_PROBE.map(({ file }) => file))],
      { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
    );

    const findings = ReportSchema.parse(JSON.parse(stdout)).diagnostics.map(
      ({ code, filename, message }) => ({
        filename,
        isBan: BANS.test(code),
        isRestricted: code === "eslint(no-restricted-imports)",
        said: `${dirname(filename)} ${message.replaceAll(filename, "")}`,
      }),
    );
    const plain = new Set(PLAIN.map(({ file }) => file));
    const saidWithoutImport = new Set(
      findings.flatMap(({ filename, said }) => (plain.has(filename) ? [said] : [])),
    );

    refused = new Set(
      findings.flatMap(({ filename, isBan, said }) =>
        isBan && !saidWithoutImport.has(said) ? [filename] : [],
      ),
    );
    stopped = new Set(
      findings.flatMap(({ filename, isRestricted }) => (isRestricted ? [filename] : [])),
    );
  }, 90_000);

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  it("are tried in at least one folder of every group", () => {
    assert.deepEqual(
      Object.entries(GROUPS).flatMap(([group, folders]) => (folders.length === 0 ? [group] : [])),
      [],
    );
  });

  it("refuse server code in every form, from every folder and through every alias", () => {
    assert.deepEqual(
      REFUSED.flatMap(({ file, label }) => (refused.has(file) ? [] : [label])),
      [],
    );
  });

  it("refuse the list operators of drizzle-orm in every server folder", () => {
    assert.deepEqual(
      lists.flatMap(({ file, label }) => (stopped.has(file) ? [] : [label])),
      [],
    );
    assert.deepEqual(
      otherOperators.flatMap(({ file, label }) => (stopped.has(file) ? [label] : [])),
      [],
    );
  });

  it("let the browser side import the contract", () => {
    assert.deepEqual(
      ALLOWED.flatMap(({ file, label }) => (refused.has(file) ? [label] : [])),
      [],
    );
  });
});
