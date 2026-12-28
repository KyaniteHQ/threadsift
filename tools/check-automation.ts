import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

import { parse } from "yaml";
import { z } from "zod";

import lintConfig from "../oxlint.config.ts";
import { commandProblems, isShell } from "./command-rules.ts";
import { buildContextProblems, devenvProblems, typeScopeProblems } from "./setup-rules.ts";
import { automationOf } from "./workflow-files.ts";
import type { Source } from "./workflow-files.ts";
import { workflowProblems } from "./workflow-rules.ts";

const root = new URL("../", import.meta.url);

const LIST_MS = 30_000;
const QUIET = { throwIfNoEntry: false } as const;

const ProjectSchema = z.object({
  extends: z.string().optional(),
  include: z.array(z.string()).default(["**/*"]),
  exclude: z.array(z.string()).default([]),
});
const ManifestSchema = z.object({
  scripts: z.object({ postinstall: z.string().optional() }).default({}),
});

const textOf = (path: string): string => readFileSync(new URL(path, root), "utf8");

const listed = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { cwd: root, encoding: "utf8", timeout: LIST_MS },
).split("\0");
const tracked = new Set(
  listed.filter((path) => path !== "" && statSync(new URL(path, root), QUIET)?.isFile() === true),
);
const copied = [...tracked].flatMap((path) =>
  path.endsWith("/UPSTREAM.md") ? [path.slice(0, -"UPSTREAM.md".length)] : [],
);
const own = [...tracked]
  .filter((path) => !copied.some((folder) => path.startsWith(folder)))
  .toSorted();
const named = (name: string): ReadonlyArray<string> =>
  own.filter((path) => path === name || path.endsWith(`/${name}`));
const problems: Array<string> = [];

const sourcesOf = (kind: string, paths: RegExp): ReadonlyArray<Source> => {
  const found = own.flatMap((path) => (paths.test(path) ? [{ path, text: textOf(path) }] : []));

  if (found.length === 0) {
    problems.push(
      `No tracked file is a ${kind}, so nothing checks one; correct tools/check-automation.ts`,
    );
  }

  return found;
};

const workflows = sourcesOf(
  "workflow or an action",
  /^\.github\/(?:workflows\/[^/]+|actions\/.+\/action)\.ya?ml$/u,
);
const scripts = [
  ...sourcesOf(
    "tool",
    /^(?:bot|smoke|tools)\/.+\.[cm]?[jt]s$|^(?:extension\/)?[\w.-]+\.config\.ts$/u,
  ),
  ...sourcesOf("shell script", /\.sh$|(?:^|\/)[\w-]+$/u).filter((source) => isShell(source)),
  ...sourcesOf("package or environment", /(?:^|\/)package\.json$|^devenv\.nix$/u),
];
const others = sourcesOf(
  "container or Worker config",
  /(?:^|\/)(?:(?:Container|Docker)file|wrangler[\w.-]*\.(?:jsonc?|toml)|cloudflare\.config\.\w+)$/u,
).filter(({ path }) => scripts.every((script) => script.path !== path));
const automation = automationOf(workflows, new Map(scripts.map(({ path, text }) => [path, text])));
problems.push(
  ...workflowProblems(automation),
  ...commandProblems([...workflows, ...scripts, ...others]),
  ...devenvProblems(textOf("devenv.nix")),
  ...buildContextProblems(
    textOf("Containerfile"),
    named(".gitignore").map((path) => ({ path, text: textOf(path) })),
    named(".dockerignore")
      .map((path) => textOf(path))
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
);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Automation: ${String(automation.workflows.length)} workflows, ${String(automation.actions.length)} actions, ${String(scripts.length)} tool files and the types of ${String(tracked.size)} tracked files keep their rules\n`,
);
