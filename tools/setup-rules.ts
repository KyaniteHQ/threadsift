import { matchesGlob, posix } from "node:path";

import type { Source } from "./workflow-files.ts";

type Problems = ReadonlyArray<string>;

export interface TypeProject {
  readonly path: string;
  readonly extends?: string | undefined;
  readonly include: ReadonlyArray<string>;
  readonly exclude: ReadonlyArray<string>;
}

export interface Tree {
  readonly tracked: ReadonlySet<string>;
  readonly projects: ReadonlyArray<TypeProject>;
  readonly lintIgnores: ReadonlyArray<string>;
  readonly installScripts: ReadonlySet<string>;
}

const TYPESCRIPT = /\.[cm]?tsx?$/u;
const COPY = /^(?:ADD|COPY) (?!.*--from=)(?<sources>(?:--\S+ )*.*) \S+$/gmu;
const TASK = /^ {4}"(?<name>[\w:-]+)" = \{\n(?<body>[\s\S]*?)\n {4}\};/gmu;
const HOOK = /^ {4}(?<name>[\w-]+) = \{\n(?<body>[\s\S]*?)\n {4}\};/gmu;
const NEEDS_PACKAGES = /\b(?:node|oxlint|playwright|pnpm|vite|vitest|wrangler)\b/u;
const DOTTED_TASK = /^ {2}(?:tasks\.| {2})"(?<name>[\w:-]+)"(?:\.exec)? = (?<body>(?!\{\n).*)$/gmu;
const DOTTED_HOOK =
  /^ {2}(?:git-hooks\.hooks\.| {2})(?<name>[\w-]+)\.(?:enable = true|entry = .*);$/gmu;

const inFolder = (project: TypeProject, pattern: string): string =>
  posix.join(posix.dirname(project.path), pattern);

const matches = (path: string, patterns: ReadonlyArray<string>): boolean =>
  patterns.some((pattern) => matchesGlob(path, pattern) || matchesGlob(path, `${pattern}/**`));

const covers = (project: TypeProject, path: string): boolean =>
  matches(
    path,
    project.include.map((pattern) => inFolder(project, pattern)),
  ) &&
  !matches(
    path,
    project.exclude.map((pattern) => inFolder(project, pattern)),
  );

function scopeProblem(tree: Tree, path: string): Problems {
  const linted = !matches(path, tree.lintIgnores);
  const typed = tree.projects.some((project) => covers(project, path));

  if (linted === typed) return [];

  return linted
    ? [
        `${path}: no tsconfig.json includes this file, so the lint checks it with the default compiler settings; add it to an include`,
      ]
    : [
        `${path}: a tsconfig.json includes this file but the lint ignores it, so no check of the gate sees its type errors; put it into the exclude of that tsconfig.json`,
      ];
}

function generatedParent(tree: Tree, project: TypeProject): Problems {
  if (project.extends?.startsWith(".") !== true) return [];

  const parent = inFolder(project, project.extends);
  const manifest = inFolder(project, "package.json");

  return tree.tracked.has(parent) || tree.installScripts.has(manifest)
    ? []
    : [
        `${project.path}: extends ${parent}, which git does not hold, and the install of ${manifest} does not make it; add a postinstall script that does`,
      ];
}

export function typeScopeProblems(tree: Tree): Problems {
  return [
    ...[...tree.tracked]
      .filter((path) => TYPESCRIPT.test(path))
      .flatMap((path) => scopeProblem(tree, path)),
    ...tree.projects.flatMap((project) => generatedParent(tree, project)),
  ];
}

function linesOf(text: string): ReadonlyArray<string> {
  return text
    .split("\n")
    .map((line) => line.trim().replace(/\/$/u, ""))
    .filter((line) => line !== "" && !line.startsWith("#"));
}

const seen = (path: string): string => path.replaceAll(/(?<=^|\/)\./gu, "dot-");

const takes = (pattern: string, path: string): boolean =>
  pattern === "." || matches(seen(path), [seen(pattern)]);

const leavesOut = (dockerignore: ReadonlyArray<string>, path: string): boolean =>
  dockerignore.reduce(
    (out, line) =>
      takes(line.replace(/^!/u, "").replace(/^\//u, ""), path) ? !line.startsWith("!") : out,
    false,
  );

function privatePaths(
  { path: file, text }: Source,
  folders: ReadonlyArray<string>,
): ReadonlyArray<readonly [pattern: string, path: string]> {
  const folder = posix.dirname(file);

  return linesOf(text)
    .filter((line) => !line.startsWith("!"))
    .flatMap((pattern) => {
      const name = pattern.replace(/^\//u, "").replaceAll("*", "x");
      const inside = folders.filter((each) => folder === "." || each.startsWith(`${folder}/`));
      const within = pattern.includes("/") ? [folder] : [folder, ...inside];

      return within.map((each) => [pattern, posix.join(each, name)] as const);
    });
}

export function buildContextProblems(
  containerfile: string,
  gitignores: ReadonlyArray<Source>,
  dockerignore: string,
): Problems {
  const sources = Array.from(containerfile.replaceAll("\\\n", " ").matchAll(COPY), ({ groups }) =>
    (groups?.["sources"] ?? "")
      .split(/\s+/u)
      .filter((word) => word !== "" && !word.startsWith("--"))
      .map((word) => posix.normalize(word).replaceAll(/^\/|\/$/gu, "") || "."),
  ).flat();

  if (sources.length === 0) {
    return [
      "Containerfile: no COPY of the checkout was found, so nothing compares it with .dockerignore; correct COPY in tools/setup-rules.ts",
    ];
  }

  const folders = sources
    .filter((source) => !/[*?[]|\.\w+$/u.test(source))
    .map((source) => (source === "." ? "any" : source));
  const excluded = linesOf(dockerignore);
  const copied = gitignores.flatMap((source) =>
    privatePaths(source, folders).flatMap(([pattern, path]) =>
      sources.some((each) => takes(each, path)) && !leavesOut(excluded, path)
        ? [[posix.join(posix.dirname(source.path), pattern), path] as const]
        : [],
    ),
  );

  return [...new Map(copied.toReversed())]
    .toReversed()
    .map(
      ([pattern, path]) =>
        `.dockerignore: git ignores ${pattern}, and the Containerfile copies the folder that holds it, so a build puts those private files into a cached layer (${path}); add them here, with **/ in front of a name that can be in any folder`,
    );
}

const blocksOf = (section: string, block: RegExp): ReadonlyMap<string, string> =>
  new Map(
    Array.from(section.matchAll(block), ({ groups }) => [
      groups?.["name"] ?? "",
      groups?.["body"] ?? "",
    ]),
  );

function afterInstall(tasks: ReadonlyMap<string, string>, name: string): boolean {
  const after = /\bafter = \[(?<names>[^\]]*)\]/u.exec(tasks.get(name) ?? "")?.groups;
  const names = Array.from((after?.["names"] ?? "").matchAll(/"([^"]+)"/gu), ([, task]) => task);

  return names.some(
    (task) => task === "ci:install" || (task !== undefined && afterInstall(tasks, task)),
  );
}

export function devenvProblems(devenv: string): Problems {
  const sectionAt = (start: string) => devenv.split(start, 2)[1]?.split("\n  };\n", 1)[0] ?? "";
  const taskSection = sectionAt("\n  tasks = {");
  const hookSection = sectionAt("\n  git-hooks.hooks = {");
  const tasks = new Map([
    ...blocksOf(taskSection, TASK),
    ...blocksOf(taskSection, DOTTED_TASK),
    ...blocksOf(devenv.replace(taskSection, ""), DOTTED_TASK),
  ]);
  const hooks = new Map([
    ...blocksOf(hookSection, HOOK),
    ...blocksOf(hookSection, DOTTED_HOOK),
    ...blocksOf(devenv.replace(hookSection, ""), DOTTED_HOOK),
  ]);

  return [
    ...(tasks.size === 0 || hooks.size === 0
      ? [
          "devenv.nix: no task or no Git hook was found, so nothing checks them; correct the patterns in tools/setup-rules.ts",
        ]
      : []),
    ...[...tasks].flatMap(([name, body]) =>
      name === "ci:install" || !NEEDS_PACKAGES.test(body) || afterInstall(tasks, name)
        ? []
        : [
            `devenv.nix: task ${name} uses the installed packages but can run beside ci:install; add ci:install to its after`,
          ],
    ),
    ...[...hooks].flatMap(([name, body]) =>
      body.includes('stages = [ "manual" ]')
        ? []
        : [
            `devenv.nix: hook ${name} runs from prek's own Git hook, which hides unstaged edits while it runs, checks the working tree instead of the commit, goes on after a failure and stops in a checkout without the generated config; give it stages = [ "manual" ] and start it from tools/git-hooks`,
          ],
    ),
  ];
}
