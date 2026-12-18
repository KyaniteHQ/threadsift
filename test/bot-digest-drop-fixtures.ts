import assert from "node:assert/strict";

import { applyOutcome } from "../src/core/compose/job-finish.ts";
import { latestTask } from "../src/features/ai/core/bot-task-rows.ts";
import { digestHandler } from "../src/features/digest/core/digest-job.ts";
import { digestKind } from "../src/features/digest/core/digest-kind.ts";
import { DIGEST_ANSWER, caseOf } from "./bot-kinds-cases.ts";
import {
  answeredAs,
  applyBotResult,
  jobRow,
  openJobOf,
  sentTask,
  taskRow,
} from "./bot-kinds-fixtures.ts";
import type { Instance } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { allJudged, storedForVerification, withOneReply } from "./x-verify-job-fixtures.ts";

const STATUS_ID = "1000000000000000002";

export async function replyDroppedAfterAnswer(instance: Instance): Promise<void> {
  const owner = insertedXItem(instance, STATUS_ID);
  const capture = withOneReply(STATUS_ID);
  const [reply] = capture.replies;

  assert.ok(reply !== undefined);
  await storedForVerification(instance, owner, STATUS_ID, capture, { judged: allJudged(capture) });

  const digests = () =>
    instance.database.count("select count(*) as n from digests where item_id = ?", owner);
  const generation = () =>
    instance.database.count("select generation as n from items where id = ?", owner);
  const before = generation();
  const job = await openJobOf(instance, { kind: "digest", itemId: owner });
  const digest = caseOf("digest");

  const sent = await answeredAs(instance, {
    kindCase: {
      ...digest,
      fits: () => ({ ...DIGEST_ANSWER, summary: reply.text, keptComments: [] }),
    },
    job,
    counters: { staleRequeues: 2 },
  });

  assert.deepEqual(JSON.parse(sent.context), {
    itemId: owner,
    generation: before,
    submitted: [reply.id],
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
  assert.equal(digests(), 0);

  const again = await sentTask(instance, job);

  assert.deepEqual(JSON.parse(again.context), { itemId: owner, generation: before, submitted: [] });
  await applyBotResult(instance, again, { ...DIGEST_ANSWER, keptComments: [] });
  assert.equal(taskRow(instance, again.id).state, "done");
  assert.equal(digests(), 1);
}
