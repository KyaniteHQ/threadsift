import { DAY_MS } from "./time-units.ts";

export const INTAKE_JOB_KINDS = ["fetch", "x_verify"] as const;

const [FETCH_JOB_KIND, X_VERIFY_JOB_KIND] = INTAKE_JOB_KINDS;

export const ITEM_JOB_KINDS = [FETCH_JOB_KIND, "digest", X_VERIFY_JOB_KIND] as const;

export const JOB_KINDS = [
  ...ITEM_JOB_KINDS,
  "topic_overview",
  "related_pick",
  "proposals",
  "topic_proposals",
  "disagreement_proposals",
  "export",
  "restore",
] as const;

export type JobKind = (typeof JOB_KINDS)[number];

export type JobSubject = "item" | "topic" | "library" | "export" | "restore";

export const JOB_SUBJECT = {
  fetch: "item",
  digest: "item",
  x_verify: "item",
  related_pick: "item",
  topic_overview: "topic",
  proposals: "library",
  topic_proposals: "library",
  disagreement_proposals: "library",
  export: "export",
  restore: "restore",
} as const satisfies Readonly<Record<JobKind, JobSubject>>;

export const AI_WORK = {
  fetch: false,
  digest: true,
  x_verify: false,
  related_pick: true,
  topic_overview: true,
  proposals: true,
  topic_proposals: true,
  disagreement_proposals: true,
  export: false,
  restore: false,
} as const satisfies Readonly<Record<JobKind, boolean>>;

export type JobKindAbout<Subject extends JobSubject> = {
  readonly [Kind in JobKind]: (typeof JOB_SUBJECT)[Kind] extends Subject ? Kind : never;
}[JobKind];

export function isJobAbout<Subject extends JobSubject>(
  subject: Subject,
  kind: JobKind,
): kind is JobKindAbout<Subject> {
  return JOB_SUBJECT[kind] === subject;
}

export function jobKindsAbout<Subject extends JobSubject>(
  subject: Subject,
): ReadonlyArray<JobKindAbout<Subject>> {
  return JOB_KINDS.filter((kind) => isJobAbout(subject, kind));
}

export const CLAIM_MARGIN_MS = 120_000;

export const RETRY_DELAYS_MS = [30_000, 120_000] as const;

export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

export const RETRY_AFTER_MAX_MS = DAY_MS;

export const SINGLE_CALLS = ["unspent", "spent"] as const;

export const JOB_STATES = ["queued", "running", "done"] as const;

export const GITHUB_WAIT = "github-rate-limit";

export const GROK_BOT_WAIT = "grok-bot";

export const REDDIT_WAIT = "reddit-limit";

export const X_API_BUDGET_WAIT = "x-api-budget";

export const X_API_RATE_WAIT = "x-api-rate";

export const WAIT_REASONS = [
  GITHUB_WAIT,
  GROK_BOT_WAIT,
  REDDIT_WAIT,
  "x-verify",
  X_API_BUDGET_WAIT,
  X_API_RATE_WAIT,
] as const;

export type JobState = (typeof JOB_STATES)[number];

export type IntakeJobKind = (typeof INTAKE_JOB_KINDS)[number];

export type WaitReason = (typeof WAIT_REASONS)[number];
