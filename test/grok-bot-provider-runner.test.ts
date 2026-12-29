import assert from "node:assert/strict";

import { it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { THREAD_ANSWER, undigestedThread } from "./bot-kinds-fixtures.ts";
import {
  GROK_BOT_IN_FLIGHT,
  botInstance,
  openJob,
  openJobOfKind,
  relatedLibrary,
  selectGrokBot,
} from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { jobRow, taskRow } from "./bot-task-rows.ts";
import { generationOf, occupyBot } from "./grok-bot-provider-fixtures.ts";
import { claimedAgain, retryAfterTimeout, unansweredClaim } from "./grok-bot-provider-walk.ts";

const FIRST_RETRY_MS = 30_000;

const SECOND_RETRY_MS = 120_000;

it("asks again a minute later while the bot holds as many tasks as it may", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const { source } = await relatedLibrary(instance);

  await selectGrokBot(instance);
  occupyBot(instance, GROK_BOT_IN_FLIGHT);

  const job = await openJob(instance, source);
  const before = Date.now();

  await executeClaimed(instance.core, job);

  const { state, attempts, next_attempt_at: due } = jobRow(instance, job.id);

  assert.deepEqual([state, attempts], ["queued", 0]);
  assert.ok(due >= before + MINUTE_MS && due <= Date.now() + MINUTE_MS);
});

it("sends a Digest job through three unanswered claims, 30 s then 2 minutes apart, and gives up with the Provider marked down", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const owner = await undigestedThread(instance);

  await selectGrokBot(instance);

  const job = await openJobOfKind(instance, {
    kind: "digest",
    itemId: owner,
    attemptGeneration: generationOf(instance, owner),
  });

  const first = await unansweredClaim(instance, job);

  assert.deepEqual(await retryAfterTimeout(instance, first.job), {
    state: "queued",
    attempts: 1,
    delay: FIRST_RETRY_MS,
  });
  assert.equal(taskRow(instance, first.id).refusal, "timeout");

  const secondClaim = await claimedAgain(instance, job);
  const second = await unansweredClaim(instance, secondClaim);

  assert.deepEqual(await retryAfterTimeout(instance, second.job), {
    state: "queued",
    attempts: 2,
    delay: SECOND_RETRY_MS,
  });
  assert.equal(taskRow(instance, second.id).refusal, "timeout");

  const thirdClaim = await claimedAgain(instance, job);
  const third = await unansweredClaim(instance, thirdClaim);

  await executeClaimed(instance.core, third.job);

  const gaveUp = jobRow(instance, job.id);

  assert.deepEqual([gaveUp.state, gaveUp.attempts], ["done", 3]);
  assert.equal(taskRow(instance, third.id).state, "failed");
  assert.equal(
    instance.database.rowCount("items", "id = ? and digest_marker = 'provider-down'", owner),
    1,
  );
  assert.equal((await answered(instance, third, { result: THREAD_ANSWER })).status, 409);
});
