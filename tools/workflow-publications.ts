import { atStep, jobsOf, stepsOf } from "./workflow-files.ts";
import type { Automation, PlacedJob, Step } from "./workflow-files.ts";
import { inlined } from "./workflow-programs.ts";

type Values = ReadonlyMap<string, string>;

interface Kind {
  readonly publishes: RegExp;
  readonly looksUp: RegExp;
  readonly nameOf: (word: string) => string;
}

interface LookedUp {
  readonly kind: Kind;
  readonly names: ReadonlyArray<string>;
}

const ROUNDS = 3;
const PUSHING_ACTION = /\/(?:build-push-action|push-to-registry)@/u;
const RELEASING_ACTION = /\/(?:action-gh-release|release-action|create-release)@/u;
const ASSIGNED =
  /^\s*(?:(?:export|local|readonly) )?(?<name>\w+)(?<more>\+?)=(?<value>\([^\n]*\)|"[^"\n]*"|'[^'\n]*'|[^\s;]+)/gmu;
const LOOPED = /\bfor (?<name>\w+) in\b/gu;
const TAGS = /(?:--tag|-t)[ =](?<tag>\S+)/gu;
const WHOLLY_LATER = /^\$\{\{(?:steps|needs|matrix)\.[^}]*\}\}$/u;
const MOVING_TAG = /:[a-z]+(?:-[a-z]+)*$/iu;

const IMAGE: Kind = {
  publishes:
    /\bimagetools create\b(?!.*--dry-run)|\bskopeo copy\b(?=[^\n]*docker:\/\/)|\b(?:podman|docker)(?: manifest)? push\b|\b(?:podman|docker|buildx?)\b[^\n]* --push\b|\bcrane (?:copy|push|tag)\b|\boras (?:copy|push|tag)\b/gmu,
  looksUp:
    /\bimagetools inspect\b|\bskopeo inspect\b|\bmanifest inspect\b|\bcrane (?:digest|manifest)\b|\boras manifest fetch\b/gu,
  nameOf: (word) => word.replace(/^(?:docker:\/\/|--\w+=)/u, "").replace(/@.*$/u, ""),
};
const RELEASE: Kind = {
  publishes: /\bgh release create\b|\bgh release upload\b(?=[^\n]*--clobber)/gu,
  looksUp: /\bgh release view\b|\bgh api\b(?=[^\n]*\/releases\/tags\/)/gu,
  nameOf: (word) => word.replace(/^.*\/releases\/tags\//u, ""),
};
const KINDS = [IMAGE, RELEASE] as const;

const joined = (text: string): string =>
  text
    .replaceAll(/\$\{\{\s*(?<inner>[^}]*?)\s*\}\}/gu, (_all, inner: string) =>
      inner.startsWith("env.")
        ? `$${inner.slice("env.".length)}`
        : `\${{${inner.replaceAll(/\s/gu, "")}}}`,
    )
    .replaceAll("\\\n", " ");

function assignedIn(text: string, known: Values): Values {
  const values = new Map(known);

  for (const { groups } of text.matchAll(ASSIGNED)) {
    const name = groups?.["name"] ?? "";
    const before = groups?.["more"] === "" ? "" : (values.get(name) ?? "");

    values.set(name, `${before} ${groups?.["value"] ?? ""}`.trim());
  }

  return values;
}

function expanded(text: string, values: Values, rounds = ROUNDS): string {
  const next = text.replaceAll(
    /\$(?:\{(?<braced>\w+)(?:\[[@*]\])?\}|(?<plain>\w+))/gu,
    (all: string, braced?: string, plain?: string) => values.get(braced ?? plain ?? "") ?? all,
  );

  return rounds === 0 || next === text ? next : expanded(next, values, rounds - 1);
}

function wordsAt(text: string, start: number): ReadonlyArray<string> {
  const words = [""];
  let quote = "";
  let depth = 0;

  for (const char of text.slice(start)) {
    const isOpen = quote !== "" || depth > 0;

    if (!isOpen && /[\n;|&)<>]/u.test(char)) break;
    if (char === quote) quote = "";
    else if (quote === "" && /["']/u.test(char)) quote = char;
    else if (!isOpen && /\s/u.test(char)) words.push("");
    else words.push((words.pop() ?? "") + char);

    if (quote === "" && char === "(") depth += 1;
    if (quote === "" && char === ")") depth -= 1;
  }

  return words.filter((word) => word !== "" && !/^\d$/u.test(word));
}

const withoutQuotes = (word: string): string =>
  word.replaceAll(/["']|\{(?=\w+\})|(?<=\$\{\w+)\}/gu, "").replaceAll(/\$\{(?=\w)/gu, "$");

function namesIn(
  kind: Kind,
  command: ReadonlyArray<string>,
  values: Values,
): ReadonlyArray<string> {
  const words = command.map((word) => expanded(word, values));
  const tags = Array.from(
    words.join(" ").matchAll(TAGS),
    ({ groups }) => groups?.["tag"]?.replace(/\)$/u, "") ?? "",
  );
  const named = words.filter((word) => !word.startsWith("-") && /[$/:.\d]/u.test(word));
  const isCopy = command.some((word) => /^(?:copy|push)$/u.test(word));
  const chosen = tags.length > 0 ? tags : isCopy ? named.slice(-1) : named;

  return chosen.map((word) => kind.nameOf(withoutQuotes(word)));
}

function actionNames(step: Step, values: Values): ReadonlyArray<string> | null {
  const { uses, with: given } = step;
  const isPush = PUSHING_ACTION.test(uses);

  if (!isPush && !RELEASING_ACTION.test(uses)) return null;

  if (isPush) {
    const pushes =
      (given["push"] ?? "false") !== "false" || /push=true/u.test(given["outputs"] ?? "");

    if (!pushes || given["tags"] === undefined) return null;

    return expanded(joined(given["tags"]), values)
      .split(/[\s,]+/u)
      .filter((tag) => tag !== "")
      .map((tag) => IMAGE.nameOf(withoutQuotes(tag)));
  }

  return [expanded(joined(given["tag_name"] ?? given["tag"] ?? "$GITHUB_REF_NAME"), values)];
}

const repositoryOf = (name: string): string => name.replace(/:[^/]*$/u, "");

function isFound(
  { kind, names }: LookedUp,
  earlier: ReadonlyArray<LookedUp>,
  looped: ReadonlySet<string>,
): boolean {
  const fixed = names.filter((name) => kind !== IMAGE || !MOVING_TAG.test(name));

  return (
    (names.length > 0 && fixed.length === 0) ||
    earlier.some(
      (each) =>
        each.kind === kind &&
        fixed.some((name) => {
          const isLooped = [...looped].some((variable) => name.endsWith(`$${variable}`));

          return (
            WHOLLY_LATER.test(name) ||
            each.names.includes(name) ||
            (isLooped && each.names.some((other) => repositoryOf(other) === repositoryOf(name)))
          );
        }),
    )
  );
}

function blindIn(automation: Automation, placed: PlacedJob): ReadonlyArray<string> {
  const { workflow, job } = placed;
  const earlier: Array<LookedUp> = [];

  return stepsOf(automation, placed).flatMap(({ step, index }) => {
    const environment = new Map(
      [workflow.env, job.env, step.env].flatMap((env) =>
        Object.entries(env).map(([name, value]) => [name, joined(value)] as const),
      ),
    );
    const run = joined(inlined(automation.scripts, step.run));
    const values = assignedIn(run, environment);
    const looped = new Set(
      Array.from(run.matchAll(LOOPED), ({ groups }) => groups?.["name"] ?? "").filter(
        (name) => !values.has(name),
      ),
    );
    const pushed = actionNames(step, values);
    const kindOfAction = PUSHING_ACTION.test(step.uses) ? IMAGE : RELEASE;
    const blind =
      pushed !== null && !isFound({ kind: kindOfAction, names: pushed }, earlier, looped)
        ? [step.uses]
        : [];
    const events = KINDS.flatMap((kind) =>
      (["looksUp", "publishes"] as const).flatMap((role) =>
        Array.from(run.matchAll(kind[role]), (match) => ({ kind, match, role })),
      ),
    ).toSorted((one, other) => one.match.index - other.match.index);

    for (const { kind, match, role } of events) {
      const names = namesIn(kind, wordsAt(run, match.index), values);

      if (role === "looksUp") earlier.push({ kind, names });
      else if (!isFound({ kind, names }, earlier, looped)) blind.push(match[0]);
    }

    return blind.map(
      (command) =>
        `${atStep(placed, index)} runs ${command} without looking up first what the name holds, so a second run replaces what the first one published; ask the registry for this same tag, or gh release view for the same release, before it`,
    );
  });
}

export const publicationProblems = (automation: Automation): ReadonlyArray<string> =>
  jobsOf(automation).flatMap((placed) => blindIn(automation, placed));
