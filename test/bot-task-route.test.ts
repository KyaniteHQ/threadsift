import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { RELATED_MAX } from "../src/core/contract/related-contract.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { readOf, readWorld } from "./ai-task-read-http.ts";
import type { ReadWorld } from "./ai-task-read-http.ts";
import { answerOf, pastDeadline, pickedFor, picksFor, retireTasks } from "./bot-task-fixtures.ts";
import { answered, errorOf } from "./bot-task-http.ts";
import { applied, sentRelatedTask, step, taskAfterStart } from "./bot-task-lifecycle.ts";
import { jobRow, taskRow } from "./bot-task-rows.ts";
import { pasteInOrder } from "./library-fixtures.ts";

describe("the result route answers each status of its contract and writes nothing on a refusal", () => {
  let instance: ReadWorld["instance"];
  let library: ReadWorld["library"];
  let agentToken = "";

  let candidate: number;
  const valid = () => answerOf(picksFor(candidate));
  const fresh = () => taskAfterStart(instance, library.source);

  beforeAll(async () => {
    ({ instance, library, agentToken } = await readWorld());
    [candidate] = library.candidates;
  });

  beforeEach(() => {
    retireTasks(instance);
  });

  afterAll(() => instance.close());

  it("stores an accepted answer on the task, leaves it running and makes the owning job due", async () => {
    const task = await fresh();
    const started = Date.now();

    const answer = await answered(instance, task, valid());
    const row = taskRow(instance, task.id);

    assert.equal(answer.status, 204);
    assert.equal(row.state, "running");
    assert.deepEqual(JSON.parse(row.result ?? "null"), picksFor(candidate));
    assert.ok((row.answered_at ?? 0) >= started);
    assert.ok(jobRow(instance, task.job.id).next_attempt_at >= started);
  });

  it("answers 401 with one body and a Bearer challenge for a missing, malformed, foreign, unknown and non-bearer credential and for a task id that is not canonical", async () => {
    const task = await fresh();
    const other = await fresh();
    const body = valid();

    const answers = await Promise.all([
      ...[
        { id: task.id, token: null },
        { id: task.id, token: "not-a-task-credential" },
        { id: task.id, token: `${task.token}x` },
        { id: task.id, token: other.token },
        { id: 999_999, token: task.token },
        { id: "abc", token: task.token },
        { id: `0${String(task.id)}`, token: task.token },
        { id: `0x${task.id.toString(16)}`, token: task.token },
        { id: `${String(task.id)}.0`, token: task.token },
      ].map((who) => answered(instance, who, body)),
      ...[`Basic ${task.token}`, ""].map((authorization) =>
        answered(instance, { id: task.id, token: null }, body, { authorization }),
      ),
    ]);

    assert.deepEqual([...new Set(answers.map(({ status }) => status))], [401]);
    assert.deepEqual(
      answers.map(({ challenge }) => challenge),
      [
        "Bearer",
        ...Array.from({ length: 8 }, () => 'Bearer error="invalid_token"'),
        "Bearer",
        "Bearer",
      ],
    );
    assert.equal(new Set(answers.map(({ text }) => text)).size, 1);
    assert.equal(taskRow(instance, task.id).answered_at, null);
  });

  it("answers 403 to the owner's session and to an agent token, and stores nothing", async () => {
    const task = await fresh();
    const body = valid();

    const path = `/api/ai-tasks/${String(task.id)}/result`;
    const session = await instance.send("POST", path, body);
    const agent = await instance.sendWithToken(agentToken, "POST", path, body);

    const mismatch = await instance.send("POST", path, body, {
      authorization: "Bearer tst_not-this-tasks-credential",
    });

    assert.deepEqual([session.status, agent.status, mismatch.status], [403, 403, 403]);
    assert.equal(taskRow(instance, task.id).answered_at, null);
  });

  it("answers 409 to a second answer, to one past the deadline before any sweep, and to a failed task", async () => {
    const answeredTask = await fresh();
    const late = await fresh();
    const failed = await fresh();

    assert.equal((await answered(instance, answeredTask, valid())).status, 204);
    pastDeadline(instance, late.id);
    instance.database.exec(
      "update ai_tasks set state = 'failed', refusal = 'timeout' where id = ?",
      failed.id,
    );

    const rowsBefore = [answeredTask, late, failed].map(({ id }) => taskRow(instance, id));

    const statuses = await Promise.all(
      [answeredTask, late, failed].map(
        async (task) => (await answered(instance, task, valid())).status,
      ),
    );

    assert.deepEqual(statuses, [409, 409, 409]);
    assert.deepEqual(
      [answeredTask, late, failed].map(({ id }) => taskRow(instance, id)),
      rowsBefore,
    );
  });

  it("answers 409 to a read and an answer for a closed task of a kind that is gone, so the bot cleans up", async () => {
    const task = await fresh();

    instance.database.exec(
      "update ai_tasks set kind = 'topic_proposals', state = 'failed', refusal = 'timeout' where id = ?",
      task.id,
    );

    const read = await readOf(instance, task.id, task.token);
    const late = await answered(instance, task, answerOf({ merges: [] }));

    assert.deepEqual([read.status, late.status], [409, 409]);
  });

  it("answers 400 with the reasons for a result the kind refuses, keeps the task open and takes a valid answer after", async () => {
    const task = await fresh();
    const unsent = 999_999;

    const notSent = await answered(instance, task, answerOf(picksFor(unsent)));

    assert.equal(notSent.status, 400);
    assert.match(errorOf(notSent.text), /candidate that was sent/u);
    assert.equal(taskRow(instance, task.id).answered_at, null);
    assert.equal(taskRow(instance, task.id).result, null);
    assert.equal((await answered(instance, task, valid())).status, 204);
  });

  it("answers 400 to six picks, also when all six were sent as candidates", async () => {
    const more = await pasteInOrder(
      instance,
      Array.from({ length: RELATED_MAX - 1 }, (_, at) => [
        `more-${String(at)}`,
        { title: `Quasar lattice ${String(at)}`, tags: ["quasar"] },
      ]),
    );
    const task = await fresh();
    const picks = [...library.candidates, ...more].map((item) => ({ item, reason: "A reason." }));

    assert.equal(picks.length, RELATED_MAX + 1);

    const refused = await answered(instance, task, answerOf({ picks }));

    assert.equal(refused.status, 400, refused.text);
    assert.equal(taskRow(instance, task.id).answered_at, null);
    assert.equal((await answered(instance, task, answerOf({ picks: picks.slice(1) }))).status, 204);
  });

  it("makes the job due at once when the bot reports an error", async () => {
    const task = await fresh();

    instance.database.exec(
      "update jobs set state = 'queued', claim_expires = null, next_attempt_at = ? where id = ?",
      Date.now() + HOUR_MS,
      task.job.id,
    );
    assert.equal((await answered(instance, task, { error: "no quota" })).status, 204);
    assert.equal(
      instance.database.rowCount(
        "jobs",
        `id = ${String(task.job.id)} and next_attempt_at <= ${String(Date.now())}`,
      ),
      1,
    );
  });

  it("applies an answer to the job's third send, at attempts 2, and writes the picks", async () => {
    const task = await sentRelatedTask(instance, library.source);
    const third = { ...task.job, attempts: 2 };

    instance.database.exec("update jobs set attempts = 2 where id = ?", task.job.id);
    assert.equal(
      (await answered(instance, task, answerOf(picksFor(library.candidates[0])))).status,
      204,
    );

    await applied(instance, third, await step(instance, third));

    assert.deepEqual(pickedFor(instance, library), [library.candidates[0]]);
    assert.deepEqual(
      [taskRow(instance, task.id).state, jobRow(instance, task.job.id).state],
      ["done", "done"],
    );
    assert.equal(jobRow(instance, task.job.id).attempts, 2);
  });
});
