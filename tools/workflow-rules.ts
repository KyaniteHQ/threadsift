import type { Action, Automation, Job, Step, Workflow } from "./workflow-files.ts";

type Problems = ReadonlyArray<string>;
type Rule = (automation: Automation) => Problems;

interface Placed {
  readonly workflow: Workflow;
  readonly name: string;
  readonly job: Job;
}

const SECRET = /\bsecrets(?:\.(?!GITHUB_TOKEN\b)\w+|\[|\))/u;
const NOT_A_PULL_REQUEST =
  /github\.event_name (?:== '(?!pull_request)\w+'|!= 'pull_request')|github\.ref == 'refs\/heads\//u;
const RUNNER_LIMIT_MINUTES = 360;
const ONE_PER_RUN = /github\.(?:run_id|sha)\b/u;
const SHARED_BRANCH =
  /\bgit push\b(?!.*(?:refs\/tags\/|--tags|--delete))|\bgh api\b.*\bgit\/refs\/heads\//u;
const OPENS_PULL_REQUEST =
  /\bgh pr create\b|\bcreate-pull-request\b|\bgh api\b[^\n]*(?:POST|--field|-[fF] )[^\n]*\/pulls\b|\bgh api\b[^\n]*\/pulls\b[^\n]*(?:POST|--field|-[fF] )/u;
const LIVE = /\btasks run live:|--project=live\b|\bTHREADSIFT_LIVE\b/u;
const PUBLISHES =
  /\bimagetools create\b(?!.*--dry-run)|\bskopeo copy\b|\b(?:podman|docker) push\b|\bbuildx? [^\n]*--push\b|\bgh release create\b/gu;
const PUSHING_ACTION = /\/(?:build-push-action|push-to-registry)@/u;
const LOOKS_UP =
  /\bimagetools inspect\b|\bskopeo inspect\b|\bimage-digest\.sh\b|\bgh release view\b/u;
const OWN_SCRIPT = /\btools\/[\w./-]+\.(?:ts|sh)\b/gu;
const REQUIRED_FIELD =
  /^\s*(?<field>[A-Z][A-Z0-9_]+): z\.(?!.*\.(?:optional|default|nullish|catch)\()/gmu;
const REQUIRED_EXPANSION = /\$\{(?<name>[A-Z][A-Z0-9_]+):\?/gu;
const SET_BY_GITHUB = /^(?:GITHUB_|RUNNER_|CI$)/u;

const jobsOf = ({ workflows }: Automation): ReadonlyArray<Placed> =>
  workflows.flatMap((workflow) =>
    Object.entries(workflow.jobs).map(([name, job]) => ({ workflow, name, job })),
  );

const atJob = ({ workflow, name }: Placed): string =>
  `${workflow.path}:${String(workflow.lineOf(["jobs", name]))}: job ${name}`;

const atStep = ({ workflow, name }: Placed, index: number): string =>
  `${workflow.path}:${String(workflow.lineOf(["jobs", name, "steps", index]))}: job ${name}`;

const textOf = ({ env, steps, with: given, secrets }: Job): string =>
  JSON.stringify({ env, steps, given, secrets });

const holdsSecret = ({ workflow, job }: Pick<Placed, "job" | "workflow">): boolean =>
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

const permissions: Rule = (automation) => [
  ...automation.workflows
    .filter((workflow) => workflow.permissions === undefined)
    .map(
      ({ path }) =>
        `${path}:1: the workflow has no permissions block, so its jobs get the default token of the repository`,
    ),
  ...jobsOf(automation)
    .filter(
      ({ job }) =>
        job.permissions === undefined &&
        job.uses === "" &&
        job.steps.every(({ uses }) => uses === "") &&
        !/github\.token|GITHUB_TOKEN|\bgh /u.test(textOf(job)),
    )
    .map(
      (placed) =>
        `${atJob(placed)} uses no token but inherits one from the workflow; declare permissions: {}`,
    ),
];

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

function restoredBy(
  action: Action,
  given: Readonly<Record<string, string>>,
): ReadonlyArray<string> {
  return action.runs.steps.flatMap((step) => {
    if (!step.uses.startsWith("actions/cache")) return [];

    const asked = /^inputs\.(?<input>[\w-]+) == '(?<value>\w+)'$/u.exec(step.if)?.groups;
    const input = asked?.["input"] ?? "";
    const value = given[input] ?? action.inputs[input]?.default ?? "";
    const runs = asked === undefined || value === asked["value"] || value.includes("${{");

    return runs ? [(step.with["path"] ?? "").trim().split("\n").join(", ")] : [];
  });
}

function cachesOf(automation: Automation, step: Step): ReadonlyArray<string> {
  if (step.uses.startsWith("actions/cache")) return [step.with["path"] ?? ""];
  if (/^actions\/setup-\w+@/u.test(step.uses) && step.with["cache"] !== undefined) {
    return step.with["cache"] === "false" ? [] : [step.with["cache"]];
  }

  const folder = step.uses.replace(/^\.\//u, "");
  const action = automation.actions.find(({ path }) => path.startsWith(`${folder}/`));

  return action === undefined ? [] : restoredBy(action, step.with);
}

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
        job.steps.some(({ run, uses }) => OPENS_PULL_REQUEST.test(`${run}\n${uses}`)) &&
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

const besideTheGate: Rule = (automation) =>
  jobsOf(automation)
    .filter(({ job }) => job.if.includes("always()") && textOf(job).includes("toJSON(needs"))
    .flatMap(({ workflow, name: gate }) => {
      const judged = reachable(workflow.jobs, gate);

      return Object.entries(workflow.jobs).flatMap(([name, job]) =>
        name === gate ||
        judged.has(name) ||
        job["continue-on-error"] !== undefined ||
        reachable(workflow.jobs, name).has(gate)
          ? []
          : [
              `${atJob({ workflow, name, job })} is not among the needs of ${gate} and does not wait for it, so its failure turns the run red while ${gate} passes; add it to the needs of ${gate}, or set continue-on-error when nothing depends on it`,
            ],
      );
    });

function tagEffect(placed: Placed, step: Step, index: number): Problems {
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

const tagEffects: Rule = (automation) =>
  jobsOf(automation)
    .filter(({ workflow }) => workflow.on.get("push") === true)
    .flatMap((placed) => placed.job.steps.flatMap((step, index) => tagEffect(placed, step, index)));

const publishes: Rule = (automation) =>
  jobsOf(automation).flatMap((placed) => {
    let before = "";

    return placed.job.steps.flatMap((step, index) => {
      if (
        PUSHING_ACTION.test(step.uses) &&
        step.with["tags"] !== undefined &&
        !LOOKS_UP.test(before)
      ) {
        return [
          `${atStep(placed, index)} runs ${step.uses} without looking up first what the name holds, so a second run replaces what the first one published`,
        ];
      }

      const blind = Array.from(step.run.matchAll(PUBLISHES)).filter(
        (found) => !LOOKS_UP.test(before + step.run.slice(0, found.index)),
      );

      before += step.run;

      return blind.map(
        ([command]) =>
          `${atStep(placed, index)} runs ${command} without looking up first what the name holds, so a second run replaces what the first one published`,
      );
    });
  });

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

function requiredBy(script: string): ReadonlyArray<string> {
  const fields = script.includes(".parse(process.env)") ? script.matchAll(REQUIRED_FIELD) : [];

  return [
    ...Array.from(fields, ({ groups }) => groups?.["field"] ?? ""),
    ...Array.from(script.matchAll(REQUIRED_EXPANSION), ({ groups }) => groups?.["name"] ?? ""),
  ].filter((name) => !SET_BY_GITHUB.test(name));
}

const missingEnvironment: Rule = (automation) =>
  jobsOf(automation).flatMap((placed) => {
    const { workflow, job } = placed;
    let supplied = JSON.stringify([workflow.env, job.env]);

    return job.steps.flatMap((step, index) => {
      const own = step.run.match(OWN_SCRIPT) ?? [];

      supplied += JSON.stringify(step);
      if (step.run.includes("GITHUB_ENV")) {
        supplied += own.map((path) => automation.scripts.get(path) ?? "").join("\n");
      }

      return own.flatMap((path) =>
        requiredBy(automation.scripts.get(path) ?? "")
          .filter((name) => !supplied.includes(name))
          .map(
            (name) =>
              `${atStep(placed, index)} runs ${path}, which needs ${name}, and nothing sets it`,
          ),
      );
    });
  });

const RULES: ReadonlyArray<Rule> = [
  timeouts,
  permissions,
  droppedRuns,
  secretsOnPullRequests,
  cachesBesideSecrets,
  heldRuns,
  besideTheGate,
  tagEffects,
  publishes,
  liveTasks,
  missingEnvironment,
];

export function workflowProblems(automation: Automation): Problems {
  return RULES.flatMap((rule) => rule(automation));
}
