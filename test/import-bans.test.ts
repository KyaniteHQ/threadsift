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
  diagnostics: z.array(z.object({ code: z.string().default(""), filename: z.string() })),
});

const FORMS = {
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
  [...new Set(globSync(`${root}/**/*.ts`, { cwd: ROOT }).map((path) => dirname(path)))].toSorted();

const serverModules = foldersWithModules("src")
  .filter((folder) => folder !== CONTRACT)
  .map((folder) => join(folder, firstModule(folder)));

const WEB = foldersWithModules("web/src").find((folder) => folder !== "web/src") ?? "web/src";
const EXTENSION = "extension/lib";
const FEATURE = foldersWithModules("src/features").find((folder) => folder.endsWith("/core"));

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
  ...probes(FEATURE ?? "src/core/kernel", ["node:fs", "cloudflare:workers"]),
  ...["./carrier.ts", "~/lib/carrier.ts", "@/lib/carrier.ts"].map((from, at) => ({
    file: join(EXTENSION, `chain-${String(at)}.ts`),
    label: `server code behind ${from} in ${EXTENSION}`,
    text: FORMS["export from"](from),
  })),
];

const ALLOWED = [WEB, EXTENSION].flatMap((importer) =>
  probes(importer, [join(CONTRACT, firstModule(CONTRACT))], "open"),
);

const isKept = (path: string): boolean =>
  !["node_modules", ".output", "dist"].includes(basename(path));

describe("the import bans of the lint", () => {
  let copy = "";
  let refused: ReadonlySet<string> = new Set();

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
    writeFileSync(join(copy, EXTENSION, "carrier.ts"), 'export { Hono } from "hono";\n');
    for (const { file, text } of [...REFUSED, ...ALLOWED]) {
      writeFileSync(join(copy, file), `${text}\n`);
    }

    const { stdout } = spawnSync(
      join(ROOT, "node_modules/.bin/oxlint"),
      ["--format=json", ...new Set([...REFUSED, ...ALLOWED].map(({ file }) => file))],
      { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
    );

    refused = new Set(
      ReportSchema.parse(JSON.parse(stdout)).diagnostics.flatMap(({ code, filename }) =>
        BANS.test(code) ? [filename] : [],
      ),
    );
  }, 90_000);

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  it("refuse server code in every form, from every folder and through every alias", () => {
    assert.deepEqual(
      REFUSED.flatMap(({ file, label }) => (refused.has(file) ? [] : [label])),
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
