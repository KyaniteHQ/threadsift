import { matchesGlob, posix } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

export type Texts = ReadonlyMap<string, string>;

type Problems = ReadonlyArray<string>;

const SECRET = /\bsecrets(?:\.(?!GITHUB_TOKEN\b)\w+|\[|\))/u;
const NOT_A_PULL_REQUEST =
  /github\.event_name (?:== '(?!pull_request)\w+'|!= 'pull_request')|github\.ref == 'refs\/heads\//u;
const PLACED_BUILD =
  /\bcf build\b|\brun build(?![\w:])|\brun build:(?:local|worker)\b|\bdeploy\b[^\n]*--dry-run\b/u;
const MIGRATION =
  /\bmigrations apply\b(?![^\n]*--local)|\bd1 execute\b(?=[^\n]*--file)(?![^\n]*--local)|\bdrizzle-kit (?:migrate|push)\b/gu;
const COPY = /^(?:ADD|COPY) (?!.*--from=)(?<sources>(?:--\S+ )*.*) \S+$/gmu;

const Triggers = z
  .union([z.string(), z.array(z.string()), z.record(z.string(), z.unknown())])
  .transform((on) => (typeof on === "string" ? [on] : Array.isArray(on) ? on : Object.keys(on)));

const WorkflowSchema = z.object({
  on: Triggers,
  env: z.unknown().optional(),
  jobs: z.record(
    z.string(),
    z.looseObject({
      if: z.union([z.string(), z.boolean()]).default("").transform(String),
      uses: z.string().default(""),
      environment: z.unknown().optional(),
      secrets: z.unknown().optional(),
    }),
  ),
});

const excludesPullRequests = (condition: string): boolean =>
  condition
    .split("||")
    .every((way) => way.split("&&").some((part) => NOT_A_PULL_REQUEST.test(part.trim())));

export function pullRequestSecrets(texts: Texts): Problems {
  const workflows = Array.from(texts, ([path, text]) => ({
    path,
    ...WorkflowSchema.parse(parse(text)),
  }));
  const reached = new Set(
    workflows.flatMap(({ on, path }) =>
      on.some((event) => event.startsWith("pull_request")) ? [path] : [],
    ),
  );

  for (const path of reached) {
    for (const { uses } of Object.values(
      workflows.find((workflow) => workflow.path === path)?.jobs ?? {},
    )) {
      if (uses.startsWith("./")) reached.add(uses.slice(2));
    }
  }

  return workflows.flatMap(({ path, env, jobs }) =>
    Object.entries(jobs).flatMap(([name, job]) =>
      reached.has(path) &&
      (job.secrets === "inherit" || SECRET.test(JSON.stringify([env, job]))) &&
      job.environment === undefined &&
      !excludesPullRequests(job.if)
        ? [
            `${path}: job ${name} reads a secret and also runs for a pull request, whose code nobody has merged; keep the secret in an environment that only main can use`,
          ]
        : [],
    ),
  );
}

function unitsOf(path: string, text: string): ReadonlyArray<string> {
  if (path.endsWith("package.json")) return text.split("\n");
  if (path.startsWith(".github/")) return text.split(/^ {2}(?=[\w-]+:\s*$)/mu);

  return path === "devenv.nix" ? text.split(/^(?=\s*(?:"[\w:-]+"|\w+) = (?:\{|'')$)/mu) : [text];
}

export function earlyMigrations(texts: Texts): Problems {
  return Array.from(texts).flatMap(([path, text]) =>
    unitsOf(path, text.replaceAll("\\\n", "  ")).flatMap((unit) =>
      Array.from(unit.matchAll(MIGRATION)).flatMap(({ 0: command, index }) =>
        PLACED_BUILD.test(unit.slice(0, index)) ||
        (path.endsWith("package.json") && !/\b(?:build|deploy)\b/u.test(unit))
          ? []
          : [
              `${path}: ${command} migrates a real database before the build, so a failed build leaves the running Worker on a schema it does not know; build first and deploy with --prebuilt`,
            ],
      ),
    ),
  );
}

const matches = (path: string, pattern: string): boolean =>
  matchesGlob(path, pattern) || matchesGlob(path, `${pattern}/**`);

function linesOf(text: string): ReadonlyArray<string> {
  return text
    .split("\n")
    .map((line) => line.trim().replace(/\/$/u, ""))
    .filter((line) => line !== "" && !line.startsWith("#"));
}

const seen = (path: string): string => path.replaceAll(/(?<=^|\/)\./gu, "dot-");

const takes = (pattern: string, path: string): boolean =>
  pattern === "." || matches(seen(path), seen(pattern));

const leavesOut = (dockerignore: ReadonlyArray<string>, path: string): boolean =>
  dockerignore.reduce(
    (out, line) =>
      takes(line.replace(/^!/u, "").replace(/^\//u, ""), path) ? !line.startsWith("!") : out,
    false,
  );

function privatePaths(
  [file, text]: readonly [path: string, text: string],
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

export function privateFilesInImage(
  containerfile: string,
  gitignores: Texts,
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
      "Containerfile: no COPY of the checkout was found, so nothing compares it with .dockerignore; correct COPY in tools/checks/automation.ts",
    ];
  }

  const folders = sources
    .filter((source) => !/[*?[]|\.\w+$/u.test(source))
    .map((source) => (source === "." ? "any" : source));
  const excluded = linesOf(dockerignore);
  const copied = Array.from(gitignores).flatMap((source) =>
    privatePaths(source, folders).flatMap(([pattern, path]) =>
      sources.some((each) => takes(each, path)) && !leavesOut(excluded, path)
        ? [[posix.join(posix.dirname(source[0]), pattern), path] as const]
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
