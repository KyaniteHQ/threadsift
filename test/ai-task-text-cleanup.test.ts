import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { z } from "zod";

import { cleanSentTexts } from "../src/core/compose/sent-text-cleanup.ts";
import { scheduledTick } from "../src/core/compose/tick.ts";
import { DAY_MS, HOUR_MS } from "../src/core/contract/time-units.ts";
import { sweepDigests } from "../src/core/kernel/digest-sweep.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

const FAR = 4_000_000_000_000;

const ROWS = [
  ["http", "running", null],
  ["http", "done", null],
  ["cli", "failed", null],
  ["grok-bot", "running", 1],
  ["grok-bot", "reported", null],
  ["grok-bot", "done", 1],
  ["grok-bot", "running", null],
] as const;

const EMPTIED = ["", "", "", "", "", "", "kept 6"];

function seedTasks(instance: Instance): void {
  ROWS.forEach(([executor, state, answeredAt], at) => {
    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state, answered_at) values ('digest', ?, 1, ?, 1, ?, ?, ?)",
      `kept ${String(at)}`,
      executor,
      FAR,
      state,
      answeredAt,
    );
  });
}

const texts = (instance: Instance) =>
  instance.database
    .rows(z.object({ inputs: z.string() }), "select inputs from ai_tasks order by id")
    .map(({ inputs }) => inputs);

describe("the hourly cleanup of the text that an older build kept", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTasks(instance);
  });

  afterEach(() => instance.close());

  it("empties every task but the one that waits for the Grok Bot, and changes nothing else", async () => {
    const others = () =>
      instance.database.rows(
        z.looseObject({}),
        "select id, kind, executor, state, deadline, answered_at, result, refusal from ai_tasks order by id",
      );
    const unchanged = others();

    await instance.tick();

    assert.deepEqual(texts(instance), EMPTIED);
    assert.deepEqual(others(), unchanged);
  });

  it("runs on a demo Instance too", async () => {
    const { core } = instance;

    await scheduledTick({ ...core, config: { ...core.config, demoMode: true } });

    assert.deepEqual(texts(instance), EMPTIED);
  });

  it("empties 500 tasks in a run and the rest in the run an hour later, and not before", async () => {
    const { db } = instance.core;
    const now = Date.now();
    const left = () => texts(instance).filter((text) => text !== "").length;

    instance.database.exec(
      "with recursive more(n) as (select 1 union all select n + 1 from more where n < 501) insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state) select 'digest', 'kept', 1, 'http', 1, 1, 'done' from more",
    );

    await cleanSentTexts(db, now);
    assert.equal(left(), 501 + ROWS.length - 500);
    await cleanSentTexts(db, now + HOUR_MS - 1);
    assert.equal(left(), 501 + ROWS.length - 500);
    await cleanSentTexts(db, now + HOUR_MS);
    assert.equal(left(), 1);
  });

  it("writes nothing while a Restore holds the library, also when the Restore starts after the run was claimed", async (t) => {
    const { db } = instance.core;
    const now = Date.now();
    const kept = texts(instance);

    instance.database.exec(HOLD_LIBRARY);
    await cleanSentTexts(db, now);
    assert.deepEqual(texts(instance), kept);
    instance.database.exec(RELEASE_LIBRARY);

    const batch = db.batch.bind(db);
    const wrapped = t.mock.method(db, "batch", (...args: Parameters<typeof batch>) => {
      instance.database.exec(HOLD_LIBRARY);
      wrapped.mock.restore();
      return batch(...args);
    });

    await cleanSentTexts(db, now);
    assert.deepEqual(texts(instance), kept);
    instance.database.exec(RELEASE_LIBRARY);
    await cleanSentTexts(db, now + HOUR_MS);
    assert.deepEqual(texts(instance), EMPTIED);
  });

  it("leaves expired tasks to the sweep after a Restore that starts once the sweep chose its stages", async () => {
    const kept = texts(instance);

    instance.database.exec(HOLD_LIBRARY);
    await sweepDigests(instance.core.db, FAR + DAY_MS + 1);
    assert.deepEqual(texts(instance), kept);
    instance.database.exec(RELEASE_LIBRARY);
    await sweepDigests(instance.core.db, FAR + DAY_MS + 1);
    assert.equal(texts(instance).at(-1), "");
  });
});
