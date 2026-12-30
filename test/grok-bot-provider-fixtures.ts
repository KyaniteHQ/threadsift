import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import type { TestContext } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { asVerified, awaitVerifiedDigest } from "../src/features/ai/core/bot-verify-wait.ts";
import { DIGEST_ANSWER } from "./bot-kinds-fixtures.ts";
import { acceptedByBot, botInstance, selectGrokBot } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";

export const VERIFY_PATH = "/api/settings/ai/verify";

export const VERIFY_ANSWER = { ...DIGEST_ANSWER, keptComments: [] };

export async function botProviderInstance(): Promise<Instance> {
  const instance = await botInstance();

  await selectGrokBot(instance);

  return instance;
}

const StoredSettings = z.object({
  provider: z.string(),
  base_url: z.string().nullable(),
  model: z.string().nullable(),
  sealed_key: z.string().nullable(),
});

export const storedSettings = (instance: Instance) =>
  instance.database.rows(
    StoredSettings,
    "select provider, base_url, model, sealed_key from settings",
  );

const Revision = z.object({ revision: z.number() });

export function revisionOf(instance: Instance): number {
  const [row] = instance.database.rows(Revision, "select revision from ai_settings_revision");

  assert.ok(row !== undefined);

  return row.revision;
}

const Marker = z.object({ digest_marker: z.string().nullable() });

export const digestMarker = (instance: Instance, itemId: number) =>
  instance.database.rows(Marker, "select digest_marker from items where id = ?", itemId)[0]
    ?.digest_marker;

export function generationOf(instance: Instance, itemId: number): number {
  return instance.database.count("select generation as n from items where id = ?", itemId);
}

const VerifyTask = z.object({ id: z.number() });

export async function sentVerifyTask(instance: Instance) {
  await selectGrokBot(instance);

  const previous = instance.database.count("select coalesce(max(id), 0) as n from ai_tasks");
  const verified = await instance.send("POST", VERIFY_PATH);

  assert.equal(verified.status, 200, verified.body);

  const [started, ...others] = instance.database.rows(
    VerifyTask,
    "select id from ai_tasks where id > ? and kind = 'digest' and executor = 'grok-bot' and job_id is null",
    previous,
  );

  assert.ok(
    started !== undefined && others.length === 0,
    "Verify must start exactly one Grok Bot Digest task",
  );

  return acceptedByBot(instance, started.id);
}

export async function startedWait(
  t: TestContext,
  instance: Instance,
  { id }: Readonly<{ id: number }>,
) {
  const caller = new AbortController();
  const verdict = awaitVerifiedDigest(instance.core.db, { taskId: id, signal: caller.signal });

  t.onTestFinished(async () => {
    caller.abort();
    await verdict;
  });
  await setImmediate();

  return { verdict, caller };
}

export async function verifyingTask(
  t: TestContext,
  instance: Instance,
  task: Readonly<{ id: number }>,
) {
  const { verdict, caller } = await startedWait(t, instance, task);

  return { result: verdict.then(asVerified), caller };
}

export function occupyBot(instance: Instance, places: number): void {
  instance.database.exec(
    "update ai_tasks set state = 'failed', refusal = 'timeout' where state = 'running'",
  );

  for (const slot of Array.from({ length: places }, (_, index) => index)) {
    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, deadline, state, callback_hash, sent_at, purpose) values ('digest', '{}', 0, 'grok-bot', ?, 'running', ?, 1, 'work')",
      Date.now() + HOUR_MS,
      `occupied-${String(slot)}`,
    );
  }
}
