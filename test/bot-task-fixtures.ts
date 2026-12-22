import assert from "node:assert/strict";

import { claimNextDue } from "../src/core/compose/jobs.ts";
import { INTAKE_JOB_KINDS, JOB_SUBJECT } from "../src/core/contract/job-contract.ts";
import type { JobKind, JobKindAbout } from "../src/core/contract/job-contract.ts";
import { bestEffort } from "../src/core/kernel/failure-log.ts";
import type { ClaimOf, ClaimedRow } from "../src/core/kernel/job-outcome.ts";
import type { JobRow } from "../src/core/kernel/schema.ts";
import { newCallbackCredential } from "../src/features/ai/core/callback-credential.ts";
import { keepSentTexts } from "./bot-sent-texts.ts";
import { KEY, PATH } from "./grok-bot-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Answer, Json } from "./instance.ts";
import { paste, inOrder } from "./library-fixtures.ts";
import { pairsOf } from "./related-fixtures.ts";

export const GROK_BOT_IN_FLIGHT = 10;

const UNREACHABLE_ADDRESS = "https://no-such-host.invalid/automations/webhook/none";

export interface BotLibrary {
  readonly source: number;
  readonly candidates: readonly [number, number];
}

export async function saveBot(instance: Instance): Promise<void> {
  keepSentTexts(instance);

  const saved = await instance.send("PUT", PATH, { webhookUrl: UNREACHABLE_ADDRESS, key: KEY });

  if (saved.status !== 200) throw new Error("the Grok Bot address was not saved");
}

export const AI_PATH = "/api/settings/ai";

export function chooseGrokBot(instance: Instance): Promise<Answer> {
  return instance.send("PUT", AI_PATH, { provider: "grok-bot" });
}

export async function selectGrokBot(instance: Instance): Promise<void> {
  const chosen = await chooseGrokBot(instance);

  assert.equal(chosen.status, 200, chosen.body);
}

export async function relatedLibrary(
  instance: Instance,
  secondCandidate: Readonly<Partial<Parameters<typeof paste>[2]>> = {},
): Promise<BotLibrary> {
  const first = await paste(instance, "near-one", { title: "Quasar lattice", tags: ["quasar"] });
  const second = await paste(instance, "near-two", {
    title: "Quasar notes",
    tags: ["quasar"],
    ...secondCandidate,
  });

  const source = await paste(instance, "source", {
    title: "Quasar lattice decoder",
    tags: ["quasar"],
  });

  await claimedNew(instance, { kind: "digest", itemId: source });

  return { source, candidates: [first, second] };
}

export const pickedFor = (
  instance: Instance,
  library: Readonly<BotLibrary>,
): ReadonlyArray<number> => pairsOf(instance, library.source).map(({ related_id: id }) => id);

export function unblock(instance: Instance, itemId: number): void {
  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = 'digest' and item_id = ? and state = 'running'",
    itemId,
  );
}

export async function claimedBotJob(instance: Instance, id: number): Promise<ClaimedRow> {
  const claimed = await claimNextDue(instance.core.db);

  assert.ok(claimed !== null, `the claim found no job, not job ${String(id)}`);
  assert.equal(claimed.id, id);

  return claimed;
}

function isOfKind<Kind extends JobKind>(kind: Kind, job: ClaimedRow): job is ClaimOf<Kind> {
  return job.kind === kind;
}

async function claimedOfKind<Kind extends JobKind>(
  instance: Instance,
  id: number,
  kind: Kind,
): Promise<ClaimOf<Kind>> {
  const claimed = await claimedBotJob(instance, id);

  assert.ok(isOfKind(kind, claimed), `job ${String(id)} is a ${claimed.kind} job, not ${kind}`);

  return claimed;
}

export function reclaimedJob(
  instance: Instance,
  job: Readonly<Pick<JobRow, "id">>,
): Promise<ClaimedRow> {
  instance.database.exec(
    "update jobs set next_attempt_at = 0, claim_expires = null where id = ?",
    job.id,
  );

  return claimedBotJob(instance, job.id);
}

export function acceptedByBot(instance: Instance, taskId: number) {
  const credential = newCallbackCredential(instance.core.crypto);

  instance.database.exec(
    "update ai_tasks set state = 'running', refusal = null, status = null, inputs = (select text from sent_texts where task_id = ai_tasks.id), sent_at = ?, callback_hash = ? where id = ?",
    Date.now(),
    credential.hash,
    taskId,
  );

  return { id: taskId, token: credential.value };
}

export type BotJobKind = JobKindAbout<"item" | "topic" | "library">;

interface QueuedJob<Kind extends BotJobKind = BotJobKind> {
  readonly kind: Kind;
  readonly itemId: number;
  readonly address?: string;
  readonly attempts?: number;
  readonly staleRequeues?: number;
  readonly attemptGeneration?: number | null;
}

const SUBJECT_OF_ITEM = {
  item: "id, null",
  topic: "null, topic_id",
  library: "null, null",
} as const;

const LAST_JOB = "select coalesce(max(id), 0) as n from jobs";

function queuedJob(
  instance: Instance,
  {
    kind,
    itemId,
    address = "https://example.com/x",
    attempts = 0,
    staleRequeues = 0,
    attemptGeneration = null,
  }: Readonly<QueuedJob>,
): number {
  const last = instance.database.count(LAST_JOB);

  instance.database.exec(
    `insert into jobs (kind, item_id, topic_id, address, state, attempts, stale_requeues, attempt_generation, next_attempt_at) select ?, ${SUBJECT_OF_ITEM[JOB_SUBJECT[kind]]}, ?, 'queued', ?, ?, ?, 0 from items where id = ?`,
    kind,
    INTAKE_JOB_KINDS.some((intake) => intake === kind) ? address : null,
    attempts,
    staleRequeues,
    attemptGeneration,
    itemId,
  );

  const id = instance.database.count(LAST_JOB);

  if (id === last) throw new Error("the job was not stored");

  return id;
}

export async function bulkJobs(
  instance: Instance,
  jobCount: number,
  kind: BotJobKind = "related_pick",
): Promise<ReadonlyArray<ClaimedRow>> {
  const first = instance.database.count("select coalesce(max(id), 0) + 1 as n from items");

  const claims: Array<ClaimedRow> = [];

  await inOrder(
    Array.from({ length: jobCount }, (_, offset) => first + offset),
    async (id) => {
      instance.database.exec(
        "insert into items (id, source, kind, normalized_url, original_url, saved_at) values (?, 'article', 'article', ?, ?, 1)",
        id,
        `https://example.com/bulk/${String(id)}`,
        `https://example.com/bulk/${String(id)}`,
      );
      instance.database.exec(
        "insert into topics (key, name) values (?, ?)",
        `bulk-${String(id)}`,
        `Bulk ${String(id)}`,
      );
      instance.database.exec(
        "update items set topic_id = (select id from topics where key = ?) where id = ?",
        `bulk-${String(id)}`,
        id,
      );

      claims.push(await claimedNew(instance, { kind, itemId: id }));
    },
  );

  return claims;
}

export function claimedNew<Kind extends BotJobKind>(
  instance: Instance,
  options: Readonly<QueuedJob<Kind>>,
): Promise<ClaimOf<Kind>> {
  return claimedOfKind(instance, queuedJob(instance, options), options.kind);
}

export function openJobOfKind<Kind extends BotJobKind>(
  instance: Instance,
  options: Readonly<QueuedJob<Kind>>,
): Promise<ClaimOf<Kind>> {
  const { kind, itemId } = options;

  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = ? and (item_id = ? or topic_id = (select topic_id from items where id = ?) or (item_id is null and topic_id is null))",
    kind,
    itemId,
    itemId,
  );

  return claimedNew(instance, options);
}

export async function openJob(
  instance: Instance,
  itemId: number,
  attempts = 0,
): Promise<ClaimOf<"related_pick">> {
  const held = instance.database.count(
    "select count(*) as n from jobs where kind = 'digest' and item_id = ? and state = 'running'",
    itemId,
  );

  unblock(instance, itemId);

  const job = await openJobOfKind(instance, { kind: "related_pick", itemId, attempts });

  if (held === 1) await claimedNew(instance, { kind: "digest", itemId });

  return job;
}

export async function botInstance(): Promise<Instance> {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();
    await saveBot(instance);
    return instance;
  } catch (error) {
    await bestEffort({ event: "test-setup-cleanup-failed", fields: {} }, () => instance.close());
    throw error;
  }
}

export function pastDeadline(instance: Instance, taskId: number): void {
  instance.database.exec(
    "update ai_tasks set deadline = ? where id = ?",
    Date.now() - 1000,
    taskId,
  );
}

export function picksFor(candidate: number, reason = "Both cover the same lattice."): Json {
  return { picks: [{ item: candidate, reason }] };
}

export function answerOf(result: Json): Json {
  return { result };
}

export function retireTasks(instance: Instance): void {
  instance.database.exec(
    "update ai_tasks set state = 'failed', refusal = 'timeout' where state = 'running' and executor = 'grok-bot'",
  );
}
