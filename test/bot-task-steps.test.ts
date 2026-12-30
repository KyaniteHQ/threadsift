import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { digestWithdrawn } from "../src/core/digest-state/digest-withdraw.ts";
import { commit } from "../src/core/library-hold/change.ts";
import { stepOf } from "../src/features/ai/core/ai-task-progress.ts";
import { readTask } from "./ai-task-read-http.ts";
import { answerOf, botInstance, picksFor, relatedLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { applied, sentRelatedTask, step as stepped, taskAfterStart } from "./bot-task-lifecycle.ts";
import { taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";
import { NO_AI_ADDRESS, saveProvider } from "./library-fixtures.ts";
import { sentIntake } from "./x-intake-fixtures.ts";

const NOW = 1000;

const UNSENT = { state: "running", sentAt: null, answeredAt: null, deadline: NOW + 1 } as const;
const SENT = { ...UNSENT, sentAt: 1 } as const;

it.each([
  { task: null, name: "no task yet", step: "start" },
  { task: { ...SENT, state: "done" }, name: "an applied task", step: "start" },
  { task: { ...SENT, state: "failed" }, name: "a failed task", step: "start" },
  { task: { ...SENT, state: "reported" }, name: "a task the bot reported", step: "charge" },
  { task: UNSENT, name: "a task that was not sent", step: "resend" },
  { task: SENT, name: "a sent task until its deadline", step: "wait" },
  { task: { ...SENT, deadline: NOW }, name: "a sent task at its deadline", step: "expire" },
  { task: { ...UNSENT, deadline: NOW }, name: "an unsent task at its deadline", step: "expire" },
  {
    task: { ...SENT, answeredAt: 2, deadline: NOW - 1 },
    name: "an answered task, also after its deadline",
    step: "apply",
  },
] as const)("the next step for $name is: $step", ({ task, step }) => {
  assert.equal(stepOf(task, NOW), step);
});

describe("a task for the Grok Bot", () => {
  let instance: Instance;
  let source: number;
  let candidates: readonly [number, number];

  beforeAll(async () => {
    instance = await botInstance(NO_AI_ADDRESS);
    ({ source, candidates } = await relatedLibrary(instance));
  });

  afterAll(() => instance.close());

  it("may be answered for one hour, and gives the bot the text that it was made for", async () => {
    const before = Date.now();
    const task = await taskAfterStart(instance, source);
    const deadline = instance.database.count(
      "select deadline as n from ai_tasks where id = ?",
      task.id,
    );

    assert.ok(deadline >= before + HOUR_MS && deadline <= Date.now() + HOUR_MS);

    const { read } = await readTask(instance, task);
    const { source: sent } = z
      .object({ source: z.object({ id: z.number(), title: z.string() }) })
      .parse(JSON.parse(read.input));

    assert.deepEqual(sent, { id: source, title: "Quasar lattice decoder" });
  });

  it("runs its job at once when the answer came while the job was being put back", async () => {
    const task = await sentRelatedTask(instance, source);
    const waiting = await stepped(instance, task.job);
    const [candidate] = candidates;

    assert.ok("deferredUntil" in waiting && waiting.deferredUntil > Date.now());
    assert.equal((await answered(instance, task, answerOf(picksFor(candidate)))).status, 204);

    const enqueued = vi.spyOn(instance.core.jobs, "enqueue").mockResolvedValue().mock.calls;

    await applied(instance, task.job, waiting);
    assert.deepEqual(enqueued, [[[task.job.id], 0]]);
  });

  it("takes no answer after an Item that it lists was withdrawn, and its job runs at once", async () => {
    const task = await sentRelatedTask(instance, source);
    const waiting = await stepped(instance, task.job);
    const [candidate, other] = candidates;

    await applied(instance, task.job, waiting);

    const dueAt = () =>
      instance.database.count("select next_attempt_at as n from jobs where id = ?", task.job.id);

    assert.ok(dueAt() > Date.now());
    await commit(instance.core.db, { withdrawn: digestWithdrawn(instance.core.db, other) });
    assert.ok(dueAt() <= Date.now());
    assert.equal(taskRow(instance, task.id).state, "failed");
    assert.equal(taskRow(instance, task.id).refusal, "stale");
    assert.notEqual((await answered(instance, task, answerOf(picksFor(candidate)))).status, 204);
    assert.equal(
      instance.database.rowCount("ai_tasks", "id = ? and result is not null", task.id),
      0,
    );
  });

  it("is abandoned when the owner chooses another Provider, but a read of an X post goes on", async () => {
    const task = await taskAfterStart(instance, source);
    const intake = await sentIntake(instance);

    await saveProvider(instance);

    assert.equal(taskRow(instance, task.id).state, "failed");
    assert.equal(taskRow(instance, task.id).refusal, "abandoned");
    assert.equal(taskRow(instance, intake.id).state, "running");
  });
});
