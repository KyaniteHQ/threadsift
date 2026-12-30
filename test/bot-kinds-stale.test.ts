import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { applyOutcome } from "../src/core/jobs/job-finish.ts";
import { latestTask } from "../src/features/ai/core/bot-task-rows.ts";
import { digestHandler } from "../src/features/digest/core/digest-job.ts";
import { digestKind } from "../src/features/digest/core/digest-kind.ts";
import { postSize } from "../src/features/digest/core/fitted-digest.ts";
import {
  DIGEST_ANSWER,
  THREAD_ANSWER,
  answeredAs,
  applyBotResult,
  digestCount,
  sentTask,
  undigestedThread,
} from "./bot-kinds-fixtures.ts";
import { botInstance, openJobOfKind } from "./bot-task-fixtures.ts";
import { jobRow, taskRow } from "./bot-task-rows.ts";
import { atClock } from "./clock-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { allJudged, storedForVerification, withOneReply } from "./x-verify-stored-fixtures.ts";

const STATUS_ID = "1000000000000000002";

it("accepts a Digest whose Item got new content between the send and the answer, writes nothing, fails the task as stale and requeues the job for 30 seconds later without an attempt", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const owner = await undigestedThread(instance);
  const job = await openJobOfKind(instance, { kind: "digest", itemId: owner });
  const sent = await answeredAs(instance, {
    answer: THREAD_ANSWER,
    job,
    counters: { staleRequeues: 2 },
    between: () => {
      instance.database.exec("update items set generation = generation + 1 where id = ?", owner);
    },
  });

  const before = Date.now();

  await atClock(
    () => before,
    () => executeClaimed(instance.core, sent.job),
  );

  const task = taskRow(instance, sent.id);
  const queued = jobRow(instance, job.id);

  assert.equal(queued.next_attempt_at, before + 30_000);
  assert.deepEqual([task.state, task.refusal], ["failed", "stale"]);
  assert.deepEqual([queued.state, queued.attempts, queued.stale_requeues], ["queued", 0, 3]);
  assert.equal(digestCount(instance, owner), 0);
});

it("throws away an answer whose reply an X check removed before the answer was written, and asks again without that reply", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const owner = insertedXItem(instance, STATUS_ID);
  const capture = withOneReply(STATUS_ID);
  const [reply] = capture.replies;

  assert.ok(reply !== undefined);
  await storedForVerification(instance, owner, STATUS_ID, capture, { judged: allJudged(capture) });

  const generation = () =>
    instance.database.count("select generation as n from items where id = ?", owner);
  const before = generation();
  const job = await openJobOfKind(instance, { kind: "digest", itemId: owner });

  const sent = await answeredAs(instance, {
    answer: { ...DIGEST_ANSWER, title: reply.text },
    job,
    counters: { staleRequeues: 2 },
  });

  assert.deepEqual(JSON.parse(sent.context), {
    itemId: owner,
    generation: before,
    submitted: [reply.id],
    language: "en",
    post: postSize((await instance.detail(owner)).postText),
  });

  const task = await latestTask(instance.core.db, job.id);

  assert.equal(task?.id, sent.id);

  assert.ok(sent.job.kind === "digest");

  const outcome = await digestKind.apply(instance.core, sent.job, task);

  assert.ok("currency" in outcome);
  assert.equal(await outcome.currency.current(), true);

  const dropped = await appliedUnderLease(
    instance,
    [{ id: reply.id, action: "delete" }],
    Date.now(),
  );

  assert.deepEqual(dropped, { kind: "applied", removed: 1, refreshed: 0 });
  assert.equal(generation(), before);
  assert.equal(await outcome.currency.current(), false);

  await applyOutcome(instance.core, sent.job, outcome, digestHandler);

  const refused = taskRow(instance, sent.id);
  const queued = jobRow(instance, job.id);

  assert.deepEqual([refused.state, refused.refusal], ["failed", "stale"]);
  assert.deepEqual([queued.state, queued.attempts, queued.stale_requeues], ["queued", 0, 3]);
  assert.equal(digestCount(instance, owner), 0);

  const again = await sentTask(instance, job);

  assert.deepEqual(JSON.parse(again.context), {
    ...z.looseObject({}).parse(JSON.parse(sent.context)),
    submitted: [],
  });
  await applyBotResult(instance, again, DIGEST_ANSWER);
  assert.equal(taskRow(instance, again.id).state, "done");
  assert.equal(digestCount(instance, owner), 1);
});
