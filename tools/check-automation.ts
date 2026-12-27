import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync, statSync } from "node:fs";

import { parse } from "yaml";
import { z } from "zod";

import lintConfig from "../oxlint.config.ts";
import { commandProblems } from "./command-rules.ts";
import { buildContextProblems, devenvProblems, typeScopeProblems } from "./setup-rules.ts";
import { automationOf } from "./workflow-files.ts";
import type { Source } from "./workflow-files.ts";
import { workflowProblems } from "./workflow-rules.ts";

const root = new URL("../", import.meta.url);

const LIST_MS = 30_000;

const ProjectSchema = z.object({
  extends: z.string().optional(),
  include: z.array(z.string()).default(["**/*"]),
  exclude: z.array(z.string()).default([]),
});
const ManifestSchema = z.object({
  scripts: z.object({ postinstall: z.string().optional() }).default({}),
});

const textOf = (path: string): string => readFileSync(new URL(path, root), "utf8");

const unmatched: Array<string> = [];

const filesOf = (pattern: string): ReadonlyArray<string> => {
  const paths = globSync(pattern, { cwd: root });

  if (paths.length === 0) unmatched.push(pattern);

  return paths;
};

const sourcesOf = (...patterns: ReadonlyArray<string>): ReadonlyArray<Source> =>
  patterns
    .flatMap((pattern) => filesOf(pattern))
    .filter((path, index, paths) => paths.indexOf(path) === index)
    .filter((path) => statSync(new URL(path, root)).isFile())
    .toSorted()
    .map((path) => ({ path, text: textOf(path) }));

const tracked = new Set(
  execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    timeout: LIST_MS,
  })
    .split("\0")
    .filter((path) => path !== "" && existsSync(new URL(path, root))),
);
const named = (name: string): ReadonlyArray<string> =>
  [...tracked].filter((path) => path === name || path.endsWith(`/${name}`));

const workflows = sourcesOf(
  ".github/workflows/*.{yml,yaml}",
  ".github/actions/**/action.{yml,yaml}",
);
const scripts = sourcesOf("tools/**/*.{js,mjs,sh,ts}", "tools/git-hooks/*");
const others = sourcesOf(
  ".agents/*",
  ".claude/hooks/*.sh",
  "{*.config.ts,wrangler*.{json,jsonc}}",
  "Containerfile",
  "devenv.nix",
  "{,extension/}package.json",
);
const automation = automationOf(workflows, new Map(scripts.map(({ path, text }) => [path, text])));
const problems = [
  ...workflowProblems(automation),
  ...commandProblems([...workflows, ...scripts, ...others]),
  ...devenvProblems(textOf("devenv.nix")),
  ...buildContextProblems(
    textOf("Containerfile"),
    named(".gitignore").map((path) => ({ path, text: textOf(path) })),
    sourcesOf(".dockerignore")
      .map(({ text }) => text)
      .join(""),
  ),
  ...typeScopeProblems({
    tracked,
    projects: named("tsconfig.json").map((path) =>
      Object.assign(ProjectSchema.parse(parse(textOf(path))), { path }),
    ),
    lintIgnores: lintConfig.ignorePatterns ?? [],
    installScripts: new Set(
      named("package.json").filter(
        (path) => ManifestSchema.parse(parse(textOf(path))).scripts.postinstall !== undefined,
      ),
    ),
  }),
];

for (const pattern of unmatched) {
  problems.push(
    `${pattern} matches no file, so nothing checks what it named; correct the pattern in tools/check-automation.ts`,
  );
}

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Automation: ${String(automation.workflows.length)} workflows, ${String(automation.actions.length)} actions, ${String(scripts.length)} tool files and the types of ${String(tracked.size)} tracked files keep their rules\n`,
);
