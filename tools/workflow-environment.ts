import { posix } from "node:path";

import { atStep, jobsOf } from "./workflow-files.ts";
import type { Automation, PlacedJob, Step } from "./workflow-files.ts";

type Names = ReadonlyArray<string>;
type Need = ReadonlyArray<Names>;
type Scripts = Automation["scripts"];

interface Run {
  readonly path: string;
  readonly before: string;
  readonly words: Names;
}

const OWN_SCRIPT = /\b(?<path>tools\/[\w./-]+\.(?:ts|sh))\b["']?(?<words>[^\n;&|]*)/gu;
const IMPORTED = /\bfrom "(?<path>\.{1,2}\/[^"]+\.ts)"/gu;
const PARSED =
  /\b(?<schema>\w+)(?:\s*\.(?:strip|loose|passthrough)\(\))?\s*\.(?:safeP|p)arse\(process\.env\)/gu;
const PARSED_IN_PLACE = /\)\s*\.(?:safeP|p)arse\(process\.env\)/gu;
const LAST_OBJECT =
  /\bz\s*\.(?:strictO|looseO|o)bject\((?![\s\S]*\bz\s*\.(?:strictO|looseO|o)bject\()/u;
const FIELD =
  /(?:\[(?<owner>\w+)\.(?<key>\w+)\]|\b(?<field>[A-Z][A-Z0-9_]+)): (?<value>(?:[^,()\n]|\((?:[^()]|\([^()]*\))*\)|\n\s*\.)+)/gu;
const OPTIONAL =
  /\.(?:catch|default|nullish|optional|prefault)\(|\bz\.undefined\(|=== "" \? \w+ :/u;
const READ = String.raw`process\.env(?:\.(?<name>[A-Z][A-Z0-9_]+)|\[(?<key>"?\w+"?)\])`;
const READ_AND_PARSED = new RegExp(
  String.raw`(?<!optional\(\)|nullish\(\))\.parse\(${READ}\)`,
  "gu",
);
const READ_OR_THROWN = new RegExp(
  String.raw`${READ} (?:\?\?|\|\|) (?:\w*(?:abort|die|fail|missing|refuse|throw)\w*)\(`,
  "giu",
);
const READ_AND_TESTED = new RegExp(
  String.raw`(?:const (?<held>\w+) = ${READ};[\s\S]{0,160}?\bif \((?:!|undefined === )?\k<held>(?: === (?:undefined|"")| == null)?(?: \|\| \k<held>[^)&]*)?\) (?:\{\s*)?(?:[^\n]*\n\s*)?(?:throw|process\.exit|fail))`,
  "gu",
);
const TESTED_IN_PLACE = new RegExp(
  String.raw`\bif \((?:!${READ}|${READ.replaceAll("?<name>", "?<name2>").replaceAll("?<key>", "?<key2>")} === (?:undefined|""))\) (?:\{\s*)?(?:[^\n]*\n\s*)?(?:throw|process\.exit|fail)`,
  "gu",
);
const ASKED = /\b(?:env|need|require)\w*\("(?<name>[A-Z][A-Z0-9_]+)"\)/giu;
const EXPANDED = /\$\{(?<name>[A-Z][A-Z0-9_]+):?\?/gu;
const TESTED_IN_SHELL =
  /(?:\[\[?|\btest) (?:-z|! -n) "?\$\{?(?<name>[A-Z][A-Z0-9_]+)(?::?-)?\}?"?(?: \]\]?)?(?: && |; then\s*)(?:\{\s*)?(?:[^\n]*\n\s*)?(?:exit|die|fail)|(?:\[\[?|\btest) -n "?\$\{?(?<other>[A-Z][A-Z0-9_]+)(?::?-)?\}?"?(?: \]\]?)? \|\| (?:\{[^}]*)?(?:exit|die|fail)/gu;
const COMMANDS = /\bconst [A-Z_]*COMMANDS = \[(?<words>[^\]]*)\] as const;/u;
const SET_BY_RUNNER = /^(?:GITHUB_|RUNNER_)|^(?:CI|HOME|PATH|SHELL|TMPDIR|USER)$/u;
const SAID = /(?:echo|printf|cat)\b[^\n]*?["' ](?<name>[A-Z][A-Z0-9_]*)(?:=|<<)/gu;
const HERE_LINE = /^\s*(?<name>[A-Z][A-Z0-9_]*)(?:=|<<)/gmu;
const TO_LATER_STEPS = "GITHUB_ENV";

const groupsOf = (text: string, pattern: RegExp): ReadonlyArray<Readonly<Record<string, string>>> =>
  Array.from(text.matchAll(pattern), ({ groups }) => groups ?? {});

function declarationOf(text: string, name: string): string {
  const [, found = ""] = text.split(new RegExp(String.raw`\bconst ${name}\b[^=\n]*= `, "u"));

  return found.split(/;\n(?=\S|\n|$)/u, 1).join("");
}

function literalOf(modules: Names, name: string, key: string): string {
  for (const text of modules) {
    const value = new RegExp(String.raw`\b${key}: "(?<value>[^"]+)"`, "u").exec(
      declarationOf(text, name),
    )?.groups?.["value"];

    if (value !== undefined) return value;
  }

  return "";
}

function constantOf(modules: Names, key: string): string {
  if (key.startsWith('"')) return key.replaceAll('"', "");

  return (
    modules
      .map((text) => /^"(?<value>[^"]+)"/u.exec(declarationOf(text, key))?.[1])
      .find(Boolean) ?? ""
  );
}

function fieldsOf(schema: string, text: string, modules: Names): Names {
  return groupsOf(schema, FIELD).flatMap(({ owner, key, field, value = "" }) => {
    const made = /^\w+$/u.test(value.trim()) ? declarationOf(text, value.trim()) : value;
    const isOptional = OPTIONAL.test(
      made.replace(/^z\.preprocess\([^\n]*\? undefined : \w+\),?/u, ""),
    );

    return isOptional ? [] : [field ?? literalOf(modules, owner ?? "", key ?? "")];
  });
}

function needOf(schema: string, text: string, modules: Names): Need {
  const isUnion = /^z\s*\.union\(/u.test(schema);
  const ways = isUnion ? schema.split(/\bz\s*\.(?:strict|loose)?[oO]bject\(/u).slice(1) : [schema];

  return ways.map((way) => fieldsOf(way, text, modules));
}

function schemaNeeds(text: string, modules: Names): ReadonlyArray<Need> {
  const inPlace = Array.from(text.matchAll(PARSED_IN_PLACE), ({ index }) => {
    const before = text.slice(0, index);

    return needOf(before.slice(before.search(LAST_OBJECT)), text, modules);
  });
  const declared = groupsOf(text, PARSED).map(({ schema = "" }) =>
    needOf(declarationOf(text, schema), text, modules),
  );

  return [...inPlace, ...declared];
}

function codeNeeds(text: string, modules: Names): ReadonlyArray<Need> {
  const reads = [READ_AND_PARSED, READ_OR_THROWN, READ_AND_TESTED, TESTED_IN_PLACE, ASKED].flatMap(
    (pattern) => groupsOf(text, pattern),
  );

  return [
    ...schemaNeeds(text, modules),
    ...reads.map(({ name, key, name2, key2 }) => [
      [name ?? name2 ?? constantOf(modules, key ?? key2 ?? "")],
    ]),
  ];
}

function shellNeeds(text: string): ReadonlyArray<Need> {
  const isOwn = (name: string): boolean =>
    new RegExp(String.raw`^\s*(?:(?:export|local|readonly) )?${name}=`, "mu").test(text);

  return [EXPANDED, TESTED_IN_SHELL]
    .flatMap((pattern) => groupsOf(text, pattern))
    .flatMap(({ name, other }) => {
      const asked = name ?? other ?? "";

      return isOwn(asked) ? [] : [[[asked]]];
    });
}

function modulesFrom(scripts: Scripts, entry: string): Names {
  const paths = new Set([entry]);

  for (const path of paths) {
    for (const { path: from = "" } of groupsOf(scripts.get(path) ?? "", IMPORTED)) {
      const imported = posix.join(posix.dirname(path), from);

      if (scripts.has(imported)) paths.add(imported);
    }
  }

  return [...paths].map((path) => scripts.get(path) ?? "");
}

function needsOf(scripts: Scripts, { path, words }: Run): ReadonlyArray<Need> {
  if (path.endsWith(".sh")) return shellNeeds(scripts.get(path) ?? "");

  const modules = modulesFrom(scripts, path);

  return modules.flatMap((text) => {
    const commands = COMMANDS.exec(text)?.groups?.["words"];
    const isAsked =
      commands === undefined ||
      words.some((word) => word.includes("$") || commands.includes(`"${word}"`)) ||
      words.length === 0;

    return isAsked ? codeNeeds(text, modules) : [];
  });
}

const runsIn = (text: string): ReadonlyArray<Run> =>
  Array.from(text.matchAll(OWN_SCRIPT), ({ index, groups }) => ({
    path: groups?.["path"] ?? "",
    before: text.slice(0, index),
    words: (groups?.["words"] ?? "").split(/\s+/u).filter((word) => /^\w/u.test(word)),
  }));

function exportedBefore({ before }: Run): Names {
  const line = before.slice(before.lastIndexOf("\n") + 1);

  return [
    ...groupsOf(before, /\bexport (?<name>[A-Z][A-Z0-9_]*)\b/gu),
    ...groupsOf(line, /(?:^|\s)(?<name>[A-Z][A-Z0-9_]*)=/gu),
  ].map(({ name = "" }) => name);
}

function leftForLater(automation: Automation, step: Step): Names {
  const folder = step.uses.replace(/^\.\//u, "");
  const action = automation.actions.find(({ path }) => posix.dirname(path) === folder);
  const inside = action?.runs.steps.flatMap((each) => leftForLater(automation, each)) ?? [];

  if (!step.run.includes(TO_LATER_STEPS)) {
    const written = runsIn(step.run)
      .map(({ path }) => automation.scripts.get(path) ?? "")
      .filter((text) => text.includes(TO_LATER_STEPS));

    return [...inside, ...written.flatMap((text) => writtenNames(text))];
  }

  const piped = runsIn(step.run).map(({ path }) => automation.scripts.get(path) ?? "");

  return [
    ...inside,
    ...writtenNames(step.run),
    ...piped.flatMap((text) => text.match(/\b[A-Z][A-Z0-9_]+\b/gu) ?? []),
  ];
}

const writtenNames = (text: string): Names =>
  [SAID, /<</u.test(text) ? HERE_LINE : SAID].flatMap((pattern) =>
    groupsOf(text, pattern).map(({ name = "" }) => name),
  );

function missingIn(automation: Automation, placed: PlacedJob): Names {
  const { workflow, job } = placed;
  const lasting = new Set([workflow.env, job.env].flatMap((env) => Object.keys(env)));

  return job.steps.flatMap((step, index) => {
    const missing = new Map<string, string>();
    const own: Run = { path: "this step", before: "", words: [] };
    const asked = [
      { run: own, needs: shellNeeds(step.run) },
      ...runsIn(step.run).map((run) => ({ run, needs: needsOf(automation.scripts, run) })),
    ];

    for (const { run, needs } of asked) {
      const given = new Set([...lasting, ...Object.keys(step.env), ...exportedBefore(run)]);

      for (const need of needs) {
        const ways = need.map((names) =>
          names.filter((name) => name !== "" && !SET_BY_RUNNER.test(name) && !given.has(name)),
        );
        const named = ways.map((names) => names.join(" and ")).join(", or ");

        if (ways.every((names) => names.length > 0)) missing.set(named, run.path);
      }
    }
    for (const name of leftForLater(automation, step)) lasting.add(name);

    return Array.from(
      missing,
      ([names, path]) =>
        `${atStep(placed, index)} runs ${path}, which needs ${names}, and nothing sets it for this step; name it in the env of the step`,
    );
  });
}

export const environmentProblems = (automation: Automation): Names =>
  jobsOf(automation).flatMap((placed) => missingIn(automation, placed));
