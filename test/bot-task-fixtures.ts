import assert from "node:assert/strict";

import { vi } from "vitest";

import { claimNextDue } from "../src/core/compose/jobs.ts";
import { INTAKE_JOB_KINDS, JOB_SUBJECT } from "../src/core/contract/job-contract.ts";
import type { JobKind } from "../src/core/contract/job-contract.ts";
import { NOTHING } from "../src/core/contract/nothing.ts";
import type { ClaimOf, ClaimedRow } from "../src/core/jobs/job-outcome.ts";
import type { JobRow } from "../src/core/schema/schema.ts";
import type { AiJob } from "../src/features/ai/core/ai-kind-types.ts";
import { newCallbackCredential } from "../src/features/ai/core/callback-credential.ts";
import { KEY, PATH } from "./grok-bot-fixtures.ts";
import { SECRET_KEY, preparedInstance } from "./instance.ts";
import type { Answer, Instance, Json } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { pairsOf } from "./related-fixtures.ts";

export const GROK_BOT_IN_FLIGHT = 10;

export const UNREACHABLE_ADDRESS = "https://no-such-host.invalid/automations/webhook/none";

export interface BotLibrary {
  readonly source: number;
  readonly candidates: readonly [number, number];
}

function keepSentTexts(instance: Instance): void {
  instance.database.script(`
    create table if not exists sent_texts (task_id integer primary key, text text not null, context text);
    create trigger if not exists sent_texts_kept after insert on ai_tasks when new.executor = 'grok-bot'
      begin insert or replace into sent_texts values (new.id, new.inputs, new.context); end;`);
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
  const wake = vi.spyOn(instance.core.jobs, "wake").mockImplementation(NOTHING);
  const chosen = await chooseGrokBot(instance).finally(() => {
    wake.mockRestore();
  });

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

function unblock(instance: Instance, itemId: number): void {
  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = 'digest' and item_id = ? and state = 'running'",
    itemId,
  );
}

export async function claimedBotJob(instance: Instance, id: number): Promise<ClaimedRow> {
  const claimed = await claimNextDue(instance.core);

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
    "update ai_tasks set state = 'running', refusal = null, status = null, inputs = (select text from sent_texts where task_id = ai_tasks.id), context = (select context from sent_texts where task_id = ai_tasks.id), sent_at = ?, callback_hash = ? where id = ?",
    Date.now(),
    credential.hash,
    taskId,
  );

  return { id: taskId, token: credential.value };
}

export type BotJobKind = AiJob["kind"];

interface QueuedJob<Kind extends BotJobKind = BotJobKind> extends Readonly<
  Partial<Pick<JobRow, "attempts" | "staleRequeues" | "attemptGeneration">>
> {
  readonly kind: Kind;
  readonly itemId: number;
  readonly address?: string;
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

export function botInstance(): Promise<Instance> {
  return preparedInstance({ secretKey: SECRET_KEY }, async (instance) => {
    await instance.setUp();
    await saveBot(instance);
  });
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
