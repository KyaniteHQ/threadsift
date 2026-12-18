import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { claimNextDue, executeClaimed } from "../src/core/compose/jobs.ts";
import {
  answerOf,
  botInstance,
  openJob,
  picksFor,
  relatedLibrary,
  GROK_BOT_IN_FLIGHT,
  selectGrokBot,
  pickedFor,
} from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { startedTask } from "./bot-task-lifecycle.ts";
import { insertedTask, jobRow, taskRow, taskRows } from "./bot-task-rows.ts";
import {
  assertDueBeyondHalfHour,
  sentReleaseWake,
  sentVerifyTask,
} from "./grok-bot-provider-fixtures.ts";
import type { Instance } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { waitingIntake } from "./x-intake-fixtures.ts";

describe("a Related pick on Grok Bot follows the lifecycle through the production runner, and a change of Provider abandons what is open", () => {
  let instance: Instance;
  let library: BotLibrary;

  before(async () => {
    instance = await botInstance();
    library = await relatedLibrary(instance);
    await selectGrokBot(instance);
  });

  after(() => instance.close());

  it("applies an answered third send at attempts 2 without counting an attempt", async () => {
    const job = await openJob(instance, library.source, 2);
    const task = await startedTask(instance, job);

    instance.database.exec("update ai_tasks set sent_at = ? where id = ?", Date.now(), task.id);
    assert.equal(
      (await answered(instance, task, answerOf(picksFor(library.candidates[0])))).status,
      204,
    );

    await executeClaimed(instance.core, job);

    const done = jobRow(instance, job.id);

    assert.deepEqual([done.state, done.attempts], ["done", 2]);
    assert.equal(instance.database.rowCount("related_items"), 1);
    assert.deepEqual(pickedFor(instance, library), [library.candidates[0]]);
  });

  it("fails every open Provider task as abandoned and makes its job due at once, leaves the X link task and the release wake alone, and runs the other Provider at the next claim", async () => {
    instance.database.exec("delete from related_items");

    const job = await openJob(instance, library.source, 0);
    const task = await startedTask(instance, job);
    const verifying = await sentVerifyTask(instance);
    const wake = await sentReleaseWake(instance);
    const intake = await waitingIntake(instance);

    instance.database.exec("update ai_tasks set sent_at = ? where id = ?", Date.now(), task.id);
    await executeClaimed(instance.core, job);
    assert.equal(jobRow(instance, job.id).next_attempt_at, taskRow(instance, task.id).deadline);

    const intakeDue = jobRow(instance, intake.job.id).next_attempt_at;

    assertDueBeyondHalfHour("the Related pick job", jobRow(instance, job.id).next_attempt_at);
    assertDueBeyondHalfHour("the X link job", intakeDue);

    await saveProvider(instance);

    for (const abandoned of [task.id, verifying.id]) {
      const row = taskRow(instance, abandoned);

      assert.deepEqual([row.state, row.refusal], ["failed", "abandoned"]);
    }

    assert.equal(taskRow(instance, intake.id).state, "running");
    assert.equal(taskRow(instance, wake.id).state, "running");
    assert.equal(jobRow(instance, intake.job.id).next_attempt_at, intakeDue);
    assert.equal(
      jobRow(instance, intake.job.id).next_attempt_at,
      taskRow(instance, intake.id).deadline,
    );
    assert.ok(jobRow(instance, job.id).next_attempt_at <= Date.now());

    instance.database.exec(
      "update jobs set state = 'done', claim_expires = null where kind = 'digest'",
    );

    const known = taskRows(instance).length;
    const claimed = await claimNextDue(instance.core.db);

    assert.equal(claimed?.id, job.id);

    await executeClaimed(instance.core, claimed ?? job);

    const [next] = taskRows(instance).slice(known);

    assert.equal(next?.executor, "http");

    const late = await answered(instance, task, answerOf(picksFor(library.candidates[0])));

    assert.equal(late.status, 409);
    assert.equal(taskRow(instance, task.id).answered_at, null);
    assert.equal(instance.database.rowCount("related_items"), 0);
  });

  it("frees the places the abandoned tasks held", async () => {
    await selectGrokBot(instance);

    for (const slot of Array.from({ length: GROK_BOT_IN_FLIGHT }, (_, at) => at)) {
      instance.database.exec(
        "update ai_tasks set sent_at = 1 where id = ?",
        insertedTask(instance, {
          kind: "digest",
          executor: "grok-bot",
          token: `held-${String(slot)}`,
        }),
      );
    }

    const busy = await instance.send("POST", "/api/settings/ai/verify");

    assert.match(busy.body, /bot-busy/u);

    await saveProvider(instance);
    await selectGrokBot(instance);

    const free = await instance.send("POST", "/api/settings/ai/verify");

    assert.equal(free.status, 200);
    assert.deepEqual(JSON.parse(free.body), {
      kind: "refused",
      reason: "unreachable",
      status: null,
    });
  });
});
