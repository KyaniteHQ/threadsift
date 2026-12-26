import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { stepOf } from "../src/features/ai/core/ai-task-progress.ts";
import { readTask } from "./ai-task-read-http.ts";
import { botInstance, relatedLibrary } from "./bot-task-fixtures.ts";
import { taskAfterStart } from "./bot-task-lifecycle.ts";
import { taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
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

  beforeAll(async () => {
    instance = await botInstance();
    ({ source } = await relatedLibrary(instance));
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

  it("is abandoned when the owner chooses another Provider, but a read of an X post goes on", async () => {
    const task = await taskAfterStart(instance, source);
    const intake = await sentIntake(instance);

    await saveProvider(instance);

    assert.equal(taskRow(instance, task.id).state, "failed");
    assert.equal(taskRow(instance, task.id).refusal, "abandoned");
    assert.equal(taskRow(instance, intake.id).state, "running");
  });
});
