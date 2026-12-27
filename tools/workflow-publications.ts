import { atStep, jobsOf } from "./workflow-files.ts";
import type { Automation, PlacedJob, Step } from "./workflow-files.ts";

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
const TAGS = /(?:--tag|-t)[ =](?<tag>\S+)/gu;
const COMES_LATER = /\$\{\{(?:steps|needs|matrix)\./u;

const repositoryOf = (word: string): string =>
  word
    .replace(/^(?:docker:\/\/|--\w+=)/u, "")
    .replace(/@.*$/u, "")
    .replace(/:(?:\$\{\{[^}]*\}\}|[^/])*$/u, "");

const IMAGE: Kind = {
  publishes:
    /\bimagetools create\b(?!.*--dry-run)|\bskopeo copy\b(?=[^\n]*docker:\/\/[^\s]+["']?\s*$)|\b(?:podman|docker)(?: manifest)? push\b|\b(?:podman|docker|buildx?)\b[^\n]* --push\b|\bcrane (?:copy|push|tag)\b/gmu,
  looksUp:
    /\bimagetools inspect\b|\bskopeo (?:inspect|list-tags)\b|\bmanifest inspect\b|\bcrane (?:digest|ls|manifest)\b|\bimage-digest\.sh\b/gu,
  nameOf: repositoryOf,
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

const commandAt = (text: string, index: number): string =>
  (text.slice(index).split(/\n|&&|\|\|?|;|\s\d?>|\)"?\s*$/mu, 1)[0] ?? "").replace(
    /^(?:docker|podman|skopeo|crane|gh|\S*image-digest\.sh)\b/u,
    "",
  );

function namesIn(kind: Kind, command: string, values: Values): ReadonlyArray<string> {
  const whole = expanded(command, values);
  const tags = Array.from(whole.matchAll(TAGS), ({ groups }) => groups?.["tag"] ?? "");
  const words = whole
    .split(/[\s()]+/u)
    .filter((word) => word !== "" && !word.startsWith("-"))
    .map((word) => word.replaceAll(/["'{]*(?=\$)|["']/gu, ""));
  const named = words.filter((word) => /[$/:.\d]/u.test(word));
  const isCopy = /^\s*(?:copy|push|manifest push)\b/u.test(command);
  const chosen = tags.length > 0 ? tags : isCopy ? named.slice(-1) : named;

  return chosen.map((word) => kind.nameOf(word.replaceAll(/["']/gu, "")));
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
      .map((tag) => repositoryOf(tag));
  }

  return [expanded(joined(given["tag_name"] ?? given["tag"] ?? "$GITHUB_REF_NAME"), values)];
}

const found = (
  kind: Kind,
  names: ReadonlyArray<string>,
  earlier: ReadonlyArray<LookedUp>,
): boolean =>
  earlier.some(
    (each) =>
      each.kind === kind &&
      (names.some((name) => COMES_LATER.test(name)) ||
        each.names.some((name) => names.includes(name))),
  );

function blindIn(placed: PlacedJob): ReadonlyArray<string> {
  const { workflow, job } = placed;
  const earlier: Array<LookedUp> = [];

  return job.steps.flatMap((step, index) => {
    const environment = new Map(
      [workflow.env, job.env, step.env].flatMap((env) =>
        Object.entries(env).map(([name, value]) => [name, joined(value)] as const),
      ),
    );
    const run = joined(step.run);
    const values = assignedIn(run, environment);
    const pushed = actionNames(step, values);
    const actionKind = PUSHING_ACTION.test(step.uses) ? IMAGE : RELEASE;
    const blind = pushed !== null && !found(actionKind, pushed, earlier) ? [step.uses] : [];
    const events = KINDS.flatMap((kind) =>
      (["looksUp", "publishes"] as const).flatMap((role) =>
        Array.from(run.matchAll(kind[role]), (match) => ({ kind, match, role })),
      ),
    ).toSorted((one, other) => one.match.index - other.match.index);

    for (const { kind, match, role } of events) {
      const names = namesIn(kind, commandAt(run, match.index), values);

      if (role === "looksUp") earlier.push({ kind, names });
      else if (!found(kind, names, earlier)) blind.push(match[0]);
    }

    return blind.map(
      (command) =>
        `${atStep(placed, index)} runs ${command} without looking up first what the name holds, so a second run replaces what the first one published; ask the registry for the same image, or gh release view for the same tag, before it`,
    );
  });
}

export const publicationProblems = (automation: Automation): ReadonlyArray<string> =>
  jobsOf(automation).flatMap((placed) => blindIn(placed));
