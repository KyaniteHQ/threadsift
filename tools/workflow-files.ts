import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";
import type { Document, Pair, YAMLMap } from "yaml";
import { z } from "zod";

const Texts = z.record(z.string(), z.unknown().transform(String));
const Tagged = z.object({ tags: z.array(z.string()).min(1) });
const Triggers = z
  .union([z.string(), z.array(z.string()), z.record(z.string(), z.unknown())])
  .transform((on): ReadonlyMap<string, boolean> => {
    if (typeof on === "string") return new Map([[on, false]]);

    if (Array.isArray(on)) return new Map(on.map((name) => [name, false]));

    return new Map(
      Object.entries(on).map(([name, filter]) => [name, Tagged.safeParse(filter).success]),
    );
  });
const Words = z
  .union([z.string().transform((name) => [name]), z.array(z.string())])
  .nullish()
  .transform((names) => names ?? []);
const Condition = z
  .union([z.string(), z.boolean()])
  .optional()
  .transform((condition) => String(condition ?? ""));

const StepSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  if: Condition,
  uses: z.string().default(""),
  run: z.string().default(""),
  env: Texts.default({}),
  with: Texts.default({}),
});

const JobSchema = z.object({
  needs: Words,
  if: Condition,
  uses: z.string().default(""),
  permissions: z.unknown().optional(),
  environment: z.unknown().optional(),
  concurrency: z.unknown().optional(),
  "timeout-minutes": z.unknown().optional(),
  "continue-on-error": z.unknown().optional(),
  env: Texts.default({}),
  with: Texts.default({}),
  secrets: z.unknown().optional(),
  steps: z.array(StepSchema).default([]),
});

const WorkflowSchema = z.object({
  on: Triggers,
  permissions: z.unknown().optional(),
  concurrency: z.unknown().optional(),
  env: Texts.default({}),
  jobs: z.record(z.string(), JobSchema),
});

const ActionSchema = z.object({
  inputs: z.record(z.string(), z.object({ default: z.unknown().transform(String) })).default({}),
  runs: z.object({ steps: z.array(StepSchema).default([]) }),
});

export type Step = z.infer<typeof StepSchema>;
export type Job = z.infer<typeof JobSchema>;
type Path = ReadonlyArray<string | number>;

export interface Source {
  readonly path: string;
  readonly text: string;
}

interface Placed extends Source {
  readonly lineOf: (path: Path) => number;
}

export interface Workflow extends Placed, z.infer<typeof WorkflowSchema> {}

export interface Action extends Placed, z.infer<typeof ActionSchema> {}

export interface Automation {
  readonly workflows: ReadonlyArray<Workflow>;
  readonly actions: ReadonlyArray<Action>;
  readonly scripts: ReadonlyMap<string, string>;
}

function pairAt(node: YAMLMap, key: string): Pair | undefined {
  return node.items.find((item) => isScalar(item.key) && item.key.value === key);
}

function offsetOf(document: Document.Parsed, path: Path): number {
  let offset = 0;
  let node: unknown = document.contents;

  for (const key of path) {
    const resolved = isAlias(node) ? node.resolve(document) : node;

    if (isMap(resolved) && typeof key === "string") {
      const pair = pairAt(resolved, key);

      offset = isScalar(pair?.key) ? (pair.key.range?.[0] ?? offset) : offset;
      node = pair?.value;
    } else if (isSeq(resolved) && typeof key === "number") {
      node = resolved.items[key];
      offset = isMap(node) ? (node.range?.[0] ?? offset) : offset;
    }
  }

  return offset;
}

function parsed<Content extends object>(
  source: Source,
  schema: z.ZodType<Content>,
): Content & Placed {
  const lines = new LineCounter();
  const document = parseDocument(source.text, { lineCounter: lines });
  const [broken] = document.errors;

  if (broken !== undefined) throw new Error(`${source.path}: ${broken.message}`);

  return Object.assign(schema.parse(document.toJS()), {
    path: source.path,
    text: source.text,
    lineOf: (path: Path) => lines.linePos(offsetOf(document, path)).line,
  });
}

export function automationOf(
  sources: ReadonlyArray<Source>,
  scripts: ReadonlyMap<string, string> = new Map(),
): Automation {
  const under = (folder: string) => sources.filter(({ path }) => path.startsWith(folder));

  return {
    workflows: under(".github/workflows/").map((source) => parsed(source, WorkflowSchema)),
    actions: under(".github/actions/").map((source) => parsed(source, ActionSchema)),
    scripts,
  };
}

export interface PlacedJob {
  readonly workflow: Workflow;
  readonly name: string;
  readonly job: Job;
}

export const jobsOf = ({ workflows }: Automation): ReadonlyArray<PlacedJob> =>
  workflows.flatMap((workflow) =>
    Object.entries(workflow.jobs).map(([name, job]) => ({ workflow, name, job })),
  );

interface PlacedStep {
  readonly step: Step;
  readonly index: number;
}

export function actionOf({ actions }: Automation, uses: string): Action | undefined {
  const folder = uses.replace(/^\.\//u, "");

  return actions.find(({ path }) => path.startsWith(`${folder}/action.y`));
}

function opened(automation: Automation, { step, index }: PlacedStep): ReadonlyArray<PlacedStep> {
  const action = actionOf(automation, step.uses);

  return [
    { step, index },
    ...(action?.runs.steps ?? []).flatMap((inner) =>
      opened(automation, { step: { ...inner, env: { ...step.env, ...inner.env } }, index }),
    ),
  ];
}

export const stepsOf = (automation: Automation, { job }: PlacedJob): ReadonlyArray<PlacedStep> =>
  job.steps.flatMap((step, index) => opened(automation, { step, index }));

export const canWrite = (permissions: unknown): boolean =>
  JSON.stringify(permissions ?? null).includes("write");

export const atJob = ({ workflow, name }: PlacedJob): string =>
  `${workflow.path}:${String(workflow.lineOf(["jobs", name]))}: job ${name}`;

export const atStep = ({ workflow, name }: PlacedJob, index: number): string =>
  `${workflow.path}:${String(workflow.lineOf(["jobs", name, "steps", index]))}: job ${name}`;
