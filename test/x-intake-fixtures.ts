import assert from "node:assert/strict";

import { z } from "zod";

import type { ClaimedJob } from "../src/core/kernel/job-outcome.ts";
import { botStep } from "../src/features/ai/core/bot-step.ts";
import { sendBotTask } from "../src/features/ai/core/bot-task-send.ts";
import { ownerOf, startBotTask } from "../src/features/ai/core/bot-task-start.ts";
import {
  plannedResults,
  refreshedEdits,
  withdrawnPlan,
} from "../src/features/x/core/x-check-apply.ts";
import { invocationBudget } from "../src/features/x/core/x-check-budget.ts";
import { checkRow, ledgerOf, ownedRun } from "../src/features/x/core/x-check-state.ts";
import { xIntakeKind } from "../src/features/x/core/x-intake.ts";
import { acceptedByBot, claimedNew } from "./bot-task-fixtures.ts";
import type { Credential } from "./bot-task-http.ts";
import type { Instance, Json } from "./instance.ts";

export interface IntakeTask {
  readonly itemId: number;
  readonly job: ClaimedJob;
  readonly id: number;
  readonly token: string;
  readonly statusId: string;
}

let nextStatus = 2_000_000_000_000_000_000n;

export const xAddressOf = (statusId: string) => `https://x.com/someone/status/${statusId}`;

export function claimedFetchJob(
  instance: Instance,
  itemId: number,
  address: string,
): Promise<ClaimedJob> {
  return claimedNew(instance, { kind: "fetch", itemId, address });
}

export function insertedXItem(instance: Instance, statusId: string): number {
  instance.database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at) values ('x', 'x-post', ?, ?, 1)",
    `https://x.com/i/status/${statusId}`,
    xAddressOf(statusId),
  );

  const [row] = instance.database.rows(
    z.object({ id: z.number() }),
    "select id from items where normalized_url = ?",
    `https://x.com/i/status/${statusId}`,
  );

  if (row === undefined) throw new Error("the Item was not stored");

  return row.id;
}

export async function failedIntake(instance: Instance): Promise<IntakeTask> {
  nextStatus += 1n;

  const statusId = String(nextStatus);
  const itemId = insertedXItem(instance, statusId);
  const job = await claimedFetchJob(instance, itemId, xAddressOf(statusId));
  const prepared = await xIntakeKind.prepare(instance.core, job);
  assert.equal(prepared.kind, "ask");
  const owner = ownerOf(job);
  const started = await startBotTask(instance.core, owner, prepared.start);
  assert.equal(started.kind, "started");
  const { task, token } = started;
  const send = await sendBotTask(instance.core, {
    kind: xIntakeKind,
    task,
    token,
    claim: owner.claim,
  });
  assert.equal(send.kind, "failed");
  return { itemId, job, id: task.id, token, statusId };
}

export async function sentIntake(instance: Instance): Promise<IntakeTask> {
  const task = await failedIntake(instance);
  return { ...task, ...acceptedByBot(instance, task.id) };
}

export function intakeTo(
  instance: Instance,
  { id, token }: Readonly<Credential>,
  body: Json,
): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json" });

  if (token !== null) headers.set("authorization", `Bearer ${token}`);

  return instance.fetch(`/api/ai-tasks/${String(id)}/intake`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

export function advancedContent(instance: Instance, itemId: number): void {
  instance.database.exec("update items set generation = generation + 1 where id = ?", itemId);
}

export function closedJob(instance: Instance, jobId: number): void {
  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where id = ?",
    jobId,
  );
}

export function openJobIds(instance: Instance, itemId: number): ReadonlyArray<number> {
  return instance.database
    .rows(
      z.object({ id: z.number() }),
      "select id from jobs where item_id = ? and state <> 'done'",
      itemId,
    )
    .map(({ id }) => id);
}

export function stepOf(instance: Instance, job: Readonly<ClaimedJob>) {
  return botStep(instance.core, job, xIntakeKind);
}

export async function waitingIntake(instance: Instance): Promise<IntakeTask> {
  const task = await sentIntake(instance);

  instance.database.exec(
    "update jobs set state = 'queued', next_attempt_at = (select deadline from ai_tasks where id = ?), claim_expires = null, wait_reason = 'grok-bot' where id = ?",
    task.id,
    task.job.id,
  );

  return task;
}

export type Results = ReadonlyArray<{ readonly id: string; readonly action: string }>;

let dailyStatus = 3_000_000_000_000_000_000n;

export function dailyIds(count: number): ReadonlyArray<string> {
  return Array.from({ length: count }, () => {
    dailyStatus += 1n;

    return String(dailyStatus);
  });
}

export function textItem(instance: Instance, statusId: string): number {
  const itemId = insertedXItem(instance, statusId);

  instance.database.exec(
    "update items set post_text = ?, fetch_result = 'ok', generation = 1 where id = ?",
    `Post ${statusId}`,
    itemId,
  );

  return itemId;
}

export function textItems(instance: Instance, ids: ReadonlyArray<string>): void {
  ids.forEach((id) => {
    textItem(instance, id);
  });
}

export function quotingItem(
  instance: Instance,
  statusId: string,
  quoted: ReadonlyArray<string>,
): number {
  const itemId = textItem(instance, statusId);

  instance.database.exec(
    "insert into threads (item_id, source, generation, x_attribution) values (?, 'x', 1, ?)",
    itemId,
    JSON.stringify([{ quotes: quoted.map((id) => ({ id })) }]),
  );

  return itemId;
}

export const deleted = (ids: ReadonlyArray<string>): Results =>
  ids.map((id) => ({ id, action: "delete" }));

export function repliedItem(instance: Instance, statusId: string, replyId: string): number {
  const itemId = textItem(instance, statusId);

  instance.database.exec(
    "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible) values (?, 'x', 1, 0, ?, 1, 'comment', 1)",
    itemId,
    replyId,
  );

  return itemId;
}

export async function plannedDailyStep(
  instance: Instance,
  results: Results,
): Promise<() => Promise<void>> {
  const { db } = instance.core;
  const row = await checkRow(db, "schedule");
  const owned = row === undefined ? null : await ownedRun(db, row, Date.now());
  const budget = invocationBudget();
  const plan = owned === null ? null : await plannedResults(db, results, budget);

  if (owned === null || plan === null) throw new Error("the daily check planned nothing");

  const ledger = ledgerOf(db, owned.fence);

  return async () => {
    await refreshedEdits(instance.core, ledger, plan.edited, Date.now(), budget);
    await withdrawnPlan(instance.core, ledger, plan, Date.now(), budget, 0);
  };
}
