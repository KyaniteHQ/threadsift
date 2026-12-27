import { environmentProblems } from "./workflow-environment.ts";
import { atStep, jobsOf } from "./workflow-files.ts";
import type { Automation, Job, PlacedJob, Step, Workflow } from "./workflow-files.ts";
import { publicationProblems } from "./workflow-publications.ts";
import { tokenProblems } from "./workflow-tokens.ts";

type Problems = ReadonlyArray<string>;
type Rule = (automation: Automation) => Problems;

const SECRET = /\bsecrets(?:\.(?!GITHUB_TOKEN\b)\w+|\[|\))/u;
const NOT_A_PULL_REQUEST =
  /github\.event_name (?:== '(?!pull_request)\w+'|!= 'pull_request')|github\.ref == 'refs\/heads\//u;
const RUNNER_LIMIT_MINUTES = 360;
const ONE_PER_RUN = /github\.(?:run_id|sha)\b/u;
const SHARED_BRANCH =
  /\bgit push\b(?!.*(?:refs\/tags\/|--tags|--delete|refs\/heads\/\S*(?:REF_NAME|ref_name|TAG|VERSION)\b|\s"?v?\d[\w.-]*"?\s*$))|\bgh api\b.*\bgit\/refs\/heads\//u;
const OPENS_PULL_REQUEST =
  /\bhub pull-request\b|\bpulls\.create\(|\bgh pr create\b|\bcreate-pull-request\b|\bgh api\b[^\n]*(?:POST|--field|-[fF] )[^\n]*\/pulls\b|\bgh api\b[^\n]*\/pulls\b[^\n]*(?:POST|--field|-[fF] )/u;
const JUDGES = /\btoJSON\(needs|\bneeds\.[\w*-]+\.result\b/iu;
const CACHING_ACTION = /^[\w.-]+\/(?:[\w.-]+-)?cache(?:-[\w.-]+)?(?:\/restore)?@/u;
const CACHE_INPUT = /^(?:cache|enable-cache|package-manager-cache)$/u;
const CACHES_BY_DEFAULT =
  /^(?:actions\/setup-go|astral-sh\/setup-uv|gradle\/actions\/setup-gradle)@/u;
const LIVE = /\btasks run live:|--project[= ]live\b|\brun [\w:]*\blive\b|\bTHREADSIFT_LIVE\b/u;
const atJob = ({ workflow, name }: PlacedJob): string =>
  `${workflow.path}:${String(workflow.lineOf(["jobs", name]))}: job ${name}`;

const textOf = ({ env, steps, with: given, secrets }: Job): string =>
  JSON.stringify({ env, steps, given, secrets });

const holdsSecret = ({ workflow, job }: Pick<PlacedJob, "job" | "workflow">): boolean =>
  job.secrets === "inherit" || SECRET.test(textOf(job) + JSON.stringify(workflow.env));

const writes = (permissions: unknown): boolean =>
  JSON.stringify(permissions ?? null).includes("write");

const groupOf = (concurrency: unknown): string =>
  typeof concurrency === "object" && concurrency !== null && "group" in concurrency
    ? String(concurrency.group)
    : String(concurrency);

const waitsForAll = (concurrency: unknown): boolean =>
  JSON.stringify(concurrency ?? null).includes('"queue":"max"');

const calledBy = ({ workflows }: Automation, uses: string): Workflow | undefined =>
  uses === "" ? undefined : workflows.find(({ path }) => path === uses.replace(/^\.\//u, ""));

const timeouts: Rule = (automation) =>
  jobsOf(automation)
    .filter(
      ({ job }) =>
        job.uses === "" &&
        (job["timeout-minutes"] === undefined ||
          Number(job["timeout-minutes"]) >= RUNNER_LIMIT_MINUTES),
    )
    .map(
      (placed) =>
        `${atJob(placed)} has no timeout-minutes below 360, so a hang holds a runner for six hours`,
    );

const permissions: Rule = (automation) =>
  automation.workflows
    .filter((workflow) => workflow.permissions === undefined)
    .map(
      ({ path }) =>
        `${path}:1: the workflow has no permissions block, so its jobs get the default token of the repository`,
    );

const dropsRuns = (concurrency: unknown): boolean =>
  concurrency !== undefined && !ONE_PER_RUN.test(groupOf(concurrency)) && !waitsForAll(concurrency);

const DROPPED =
  "two pushes share this concurrency group, and GitHub drops the waiting run of a group; put github.run_id into the group of a push, or set queue: max";

const droppedRuns: Rule = (automation) => [
  ...automation.workflows
    .filter(({ on, concurrency }) => on.has("push") && dropsRuns(concurrency))
    .map((workflow) => `${workflow.path}:${String(workflow.lineOf(["concurrency"]))}: ${DROPPED}`),
  ...jobsOf(automation)
    .filter(({ workflow, job }) => workflow.on.has("push") && dropsRuns(job.concurrency))
    .map(
      ({ workflow, name }) =>
        `${workflow.path}:${String(workflow.lineOf(["jobs", name, "concurrency"]))}: ${DROPPED}`,
    ),
];

const excludesPullRequests = (condition: string): boolean =>
  condition
    .split("||")
    .every((way) => way.split("&&").some((part) => NOT_A_PULL_REQUEST.test(part.trim())));

function pullRequestWorkflows(automation: Automation): ReadonlySet<string> {
  const direct = automation.workflows.filter(
    ({ on }) => on.has("pull_request") || on.has("pull_request_target"),
  );
  const called = direct.flatMap(({ jobs }) =>
    Object.values(jobs).flatMap(({ uses }) => calledBy(automation, uses)?.path ?? []),
  );

  return new Set([...direct.map(({ path }) => path), ...called]);
}

const secretsOnPullRequests: Rule = (automation) => {
  const reached = pullRequestWorkflows(automation);

  return jobsOf(automation)
    .filter(
      ({ workflow, job }) =>
        reached.has(workflow.path) &&
        holdsSecret({ workflow, job }) &&
        job.environment === undefined &&
        !excludesPullRequests(job.if),
    )
    .map(
      (placed) =>
        `${atJob(placed)} reads a secret and also runs for a pull request, whose code nobody has merged; keep the secret in an environment that only main can use`,
    );
};

function isSkipped(condition: string, inputs: ReadonlyMap<string, string>): boolean {
  const asked =
    /^(?:\$\{\{\s*)?inputs\.(?<input>[\w-]+)(?: (?<how>[!=]=) (?:'(?<text>[^']*)'|(?<bare>true|false)))?(?:\s*\}\})?$/u.exec(
      condition.trim(),
    )?.groups;
  const value = inputs.get(asked?.["input"] ?? "")?.toLowerCase();

  if (asked === undefined || value === undefined || value.includes("${{")) return false;

  const wanted = asked["text"] ?? asked["bare"];

  if (wanted === undefined) return value === "";

  return (value === wanted.toLowerCase()) !== (asked["how"] === "==");
}

function cachesOf(
  automation: Automation,
  step: Step,
  inputs: ReadonlyMap<string, string> = new Map(),
): ReadonlyArray<string> {
  if (isSkipped(step.if, inputs)) return [];
  if (CACHING_ACTION.test(step.uses)) {
    return [(step.with["path"] ?? step.uses).trim().split("\n").join(", ")];
  }

  const asked = Object.entries(step.with).flatMap(([name, given]) =>
    CACHE_INPUT.test(name) || /\btype=gha\b/u.test(given) ? [filled(given, inputs)] : [],
  );

  if (!step.uses.startsWith("./")) {
    const isDefault = CACHES_BY_DEFAULT.test(step.uses) && asked.length === 0;

    return isDefault ? [step.uses] : asked.filter((given) => !/^(?:|false)$/iu.test(given));
  }

  const folder = step.uses.replace(/^\.\//u, "");
  const action = automation.actions.find(({ path }) => path.startsWith(`${folder}/`));

  if (action === undefined) return [];

  const given = new Map([
    ...Object.entries(action.inputs).map(([name, input]) => [name, input.default] as const),
    ...Object.entries(step.with).map(([name, value]) => [name, filled(value, inputs)] as const),
  ]);

  return action.runs.steps.flatMap((inner) => cachesOf(automation, inner, given));
}

const filled = (value: string, inputs: ReadonlyMap<string, string>): string => {
  const name = /^\$\{\{\s*inputs\.(?<name>[\w-]+)\s*\}\}$/u.exec(value)?.groups?.["name"];

  return name === undefined ? value : (inputs.get(name) ?? value);
};

const cachesBesideSecrets: Rule = (automation) =>
  jobsOf(automation)
    .filter(
      ({ workflow, job }) =>
        holdsSecret({ workflow, job }) || writes(job.permissions ?? workflow.permissions),
    )
    .flatMap((placed) =>
      placed.job.steps.flatMap((step, index) =>
        cachesOf(automation, step).map(
          (path) =>
            `${atStep(placed, index)} holds a secret or a write token and restores the cache of ${path}, which is not signed and which any run on main can write; turn that cache off here`,
        ),
      ),
    );

const heldRuns: Rule = (automation) =>
  jobsOf(automation)
    .filter(
      ({ workflow, job }) =>
        job.steps.some(({ run, uses, with: given }) =>
          OPENS_PULL_REQUEST.test(`${run}\n${uses}\n${given["script"] ?? ""}`),
        ) &&
        !holdsSecret({ workflow, job }) &&
        !textOf(job).includes("/approve"),
    )
    .map(
      (placed) =>
        `${atJob(placed)} opens a pull request with the workflow token, and GitHub holds the runs of such a pull request; approve them (POST actions/runs/<id>/approve) or use another token, because a dispatched run satisfies no required check`,
    );

function reachable(jobs: Workflow["jobs"], start: string): ReadonlySet<string> {
  const found = new Set<string>();

  const visit = (name: string): void => {
    for (const next of jobs[name]?.needs ?? []) {
      if (!found.has(next)) {
        found.add(next);
        visit(next);
      }
    }
  };

  visit(start);

  return found;
}

const isTolerated = (job: Job): boolean =>
  /^(?:\$\{\{\s*)?true(?:\s*\}\})?$/iu.test(String(job["continue-on-error"]));

const unreadResults: Rule = (automation) =>
  jobsOf(automation)
    .filter(({ job }) => /always\(\)|!cancelled\(\)/u.test(job.if))
    .flatMap((placed) => {
      const text = JSON.stringify(placed.job.steps);
      const isRead = (name: string): boolean =>
        new RegExp(String.raw`(?:\.|\["|\.\\*")${name}\b(?:\\*"\]?)?\.result\b`, "u").test(text);
      const read = placed.job.needs.filter((name) => isRead(name));

      return read.length === 0
        ? []
        : placed.job.needs
            .filter((name) => !isRead(name))
            .map(
              (name) =>
                `${atJob(placed)} needs ${name} and never reads its result, so a failure of ${name} passes; test needs.${name}.result as well`,
            );
    });

const besideTheGate: Rule = (automation) =>
  jobsOf(automation)
    .filter(({ job }) => /always\(\)|!cancelled\(\)/u.test(job.if) && JUDGES.test(textOf(job)))
    .flatMap(({ workflow, name: gate }) => {
      const judged = reachable(workflow.jobs, gate);

      return Object.entries(workflow.jobs).flatMap(([name, job]) =>
        name === gate ||
        judged.has(name) ||
        isTolerated(job) ||
        reachable(workflow.jobs, name).has(gate)
          ? []
          : [
              `${atJob({ workflow, name, job })} is not among the needs of ${gate} and does not wait for it, so its failure turns the run red while ${gate} passes; add it to the needs of ${gate}, or set continue-on-error: true when nothing depends on it`,
            ],
      );
    });

function tagEffect(placed: PlacedJob, step: Step, index: number): Problems {
  if (
    SHARED_BRANCH.test(step.run) &&
    !/\b(?:needs|steps)\.[\w-]+\.outputs\./u.test(placed.job.if + step.if)
  ) {
    return [
      `${atStep(placed, index)} moves a shared branch for every tag, also for a release candidate or an older tag; decide it in the release plan and test that output in the if of the step`,
    ];
  }

  return SECRET.test(JSON.stringify([step.env, step.with, step.run])) && !step.if.includes("steps.")
    ? [
        `${atStep(placed, index)} uses a secret for every tag; ask in an earlier step of this job whether a newer tag has replaced this one, and test that output in the if of the step`,
      ]
    : [];
}

const tagEffects: Rule = (automation) => {
  const onTags = jobsOf(automation).filter(({ workflow }) => workflow.on.get("push") === true);

  return [
    ...onTags
      .filter(({ job }) => SECRET.test(JSON.stringify(job.env)))
      .map(
        (placed) =>
          `${atJob(placed)} gives a secret to all its steps for every tag; give it to the step that needs it, and test in the if of that step whether a newer tag has replaced this one`,
      ),
    ...onTags.flatMap((placed) =>
      placed.job.steps.flatMap((step, index) => tagEffect(placed, step, index)),
    ),
  ];
};

const liveTasks: Rule = (automation) =>
  jobsOf(automation)
    .filter(
      ({ workflow, job }) =>
        (workflow.on.has("push") || workflow.on.has("pull_request")) && LIVE.test(textOf(job)),
    )
    .map(
      (placed) =>
        `${atJob(placed)} runs the live check, which spends the quota of outside services, for every push or pull request; run it from a workflow with a schedule or a manual start`,
    );

const RULES: ReadonlyArray<Rule> = [
  timeouts,
  permissions,
  tokenProblems,
  droppedRuns,
  secretsOnPullRequests,
  cachesBesideSecrets,
  heldRuns,
  besideTheGate,
  unreadResults,
  tagEffects,
  publicationProblems,
  liveTasks,
  environmentProblems,
];

export function workflowProblems(automation: Automation): Problems {
  return RULES.flatMap((rule) => rule(automation));
}
