import assert from "node:assert/strict";

import { z } from "zod";

import type { ClaimOf } from "../src/core/jobs/job-outcome.ts";
import { sendBotTask } from "../src/features/ai/core/bot-task-send.ts";
import { ownerOf, startBotTask } from "../src/features/ai/core/bot-task-start.ts";
import { xIntakeKind } from "../src/features/x/core/x-intake.ts";
import { acceptedByBot, claimedNew } from "./bot-task-fixtures.ts";
import type { Credential } from "./bot-task-http.ts";
import type { Instance, Json } from "./instance.ts";

export { supplyDigest } from "./supplied-digest-fixtures.ts";

export interface IntakeTask {
  readonly itemId: number;
  readonly job: ClaimOf<"fetch">;
  readonly id: number;
  readonly token: string;
  readonly statusId: string;
}

let nextStatus = 2_000_000_000_000_000_000n;

export const xAddressOf = (statusId: string) => `https://x.com/someone/status/${statusId}`;

function claimedFetchJob(
  instance: Instance,
  itemId: number,
  address: string,
): Promise<ClaimOf<"fetch">> {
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

export async function preparedIntake(instance: Instance) {
  nextStatus += 1n;

  const statusId = String(nextStatus);
  const itemId = insertedXItem(instance, statusId);
  const job = await claimedFetchJob(instance, itemId, xAddressOf(statusId));
  const prepared = await xIntakeKind.prepare(instance.core, job);
  assert.equal(prepared.kind, "ask");
  return { statusId, itemId, job, start: prepared.start };
}

async function failedIntake(instance: Instance): Promise<IntakeTask> {
  const { statusId, itemId, job, start } = await preparedIntake(instance);
  const owner = ownerOf(job);
  const started = await startBotTask(instance.core, owner, start);
  assert.equal(started.kind, "started");
  const { task, token } = started;
  const send = await sendBotTask(instance.core, {
    kind: xIntakeKind,
    task,
    token,
    claim: owner.claim,
    signal: null,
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

export async function waitingIntake(instance: Instance): Promise<IntakeTask> {
  const task = await sentIntake(instance);

  instance.database.exec(
    "update jobs set state = 'queued', next_attempt_at = (select deadline from ai_tasks where id = ?), claim_expires = null, wait_reason = 'grok-bot' where id = ?",
    task.id,
    task.job.id,
  );

  return task;
}
