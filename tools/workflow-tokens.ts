import { atStep, jobsOf, stepsOf } from "./workflow-files.ts";
import type { Automation, PlacedJob, Step } from "./workflow-files.ts";
import { reachedBy } from "./workflow-programs.ts";

type Problems = ReadonlyArray<string>;

const TOKEN = /\bgithub\.token\b|\bsecrets\.GITHUB_TOKEN\b/u;
const ASKS_GITHUB =
  /\bgh (?=[a-z])|"gh"|\bhub\b|\bapi\.github\.com\b|\bGH_TOKEN\b|\bGITHUB_TOKEN\b|\bgithub\.token\b/u;
const OVER_GIT = /\bgit\b[^\n]*\b(?:clone|fetch|ls-remote|pull|push|submodule)\b/u;
const UNSEEN =
  /\b(?:bunx|npx|make)\b|\bdevenv tasks run\b|\bpnpm (?:dlx|exec) (?!oxfmt|oxlint|vitest)|\b(?:docker|podman) (?:build|run)\b/u;
const CHECKOUT = /^actions\/checkout@/u;
const WITHOUT_TOKEN = /^actions\/(?:cache|(?:up|down)load-artifact)(?:\/\w+)?@/u;
const READS_ONLY = /^(?:actions\/setup-[\w-]+|cachix\/[\w-]+|docker\/setup-[\w-]+)@/u;

const canWrite = (permissions: unknown): boolean =>
  JSON.stringify(permissions ?? null).includes("write");
const isNothing = (permissions: unknown): boolean =>
  typeof permissions === "object" &&
  permissions !== null &&
  Object.values(permissions).every((granted) => granted === "none");

const isAction = ({ uses }: Step): boolean => uses !== "" && !uses.startsWith("./");

function unusedTokens(automation: Automation, placed: PlacedJob): Problems {
  const { workflow, name, job } = placed;
  const at = `${workflow.path}:${String(workflow.lineOf(["jobs", name]))}: job ${name}`;
  const steps = stepsOf(automation, placed);
  const texts = steps.map(({ step }) => reachedBy(automation.scripts, step.run));
  const granted = job.permissions ?? workflow.permissions;
  const asks = steps.some(
    ({ step }, index) =>
      ASKS_GITHUB.test(texts[index] ?? "") ||
      TOKEN.test(JSON.stringify([step.with, step.env, job.env])),
  );
  const isUsedBy = (action: RegExp): boolean =>
    steps.some(({ step }) => isAction(step) && !action.test(step.uses));
  const writes =
    asks ||
    texts.some((text) => OVER_GIT.test(text)) ||
    steps.some(
      ({ step }) =>
        isAction(step) &&
        ![CHECKOUT, WITHOUT_TOKEN, READS_ONLY].some((action) => action.test(step.uses)),
    );
  const problems: Array<string> = [];

  if (!asks && !isUsedBy(WITHOUT_TOKEN) && !isNothing(granted)) {
    problems.push(
      `${at} uses no token but ${job.permissions === undefined ? "inherits one from the workflow" : "asks for one"}; declare permissions: {}`,
    );
  } else if (!writes && canWrite(granted)) {
    problems.push(
      `${at} holds a token that can write, and no step of it writes to GitHub; grant only what its steps use`,
    );
  }

  const isGiven = (env: Readonly<Record<string, string>>, reached: Problems): Problems =>
    Object.entries(env).flatMap(([variable, value]) =>
      TOKEN.test(value) &&
      !reached.some(
        (text) =>
          ASKS_GITHUB.test(text) ||
          UNSEEN.test(text) ||
          new RegExp(String.raw`\b${variable}\b`, "u").test(text),
      )
        ? [variable]
        : [],
    );
  const unread =
    "holds the workflow token, and no program it runs reads it; remove it from the env";

  problems.push(
    ...isGiven({ ...workflow.env, ...job.env }, texts).map(
      (variable) => `${at} gives its steps ${variable}, which ${unread}`,
    ),
  );

  for (const [position, { step, index }] of steps.entries()) {
    const given = step.uses === "" ? isGiven(step.env, [texts[position] ?? ""]) : [];

    for (const variable of given) {
      problems.push(`${atStep(placed, index)} is given ${variable}, which ${unread}`);
    }
    if (
      CHECKOUT.test(step.uses) &&
      step.with["persist-credentials"] !== "false" &&
      !texts.slice(position).some((text) => OVER_GIT.test(text))
    ) {
      problems.push(
        `${atStep(placed, index)} leaves the workflow token in .git/config for every later step, and none of them uses git over the network; set persist-credentials: false`,
      );
    }
  }

  return problems;
}

export const tokenProblems = (automation: Automation): Problems =>
  jobsOf(automation)
    .filter(({ job }) => job.uses === "")
    .flatMap((placed) => unusedTokens(automation, placed));
