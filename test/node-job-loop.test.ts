import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { JobLoop } from "../src/targets/node/job-loop.ts";
import { claims, releaseClaim } from "./claim-fixtures.ts";
import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { silent } from "./loopback-server.ts";
import { storedItem } from "./reading-fixtures.ts";

const EARLY_WORK_MS = 200;

const JobSchema = z.object({ state: z.string(), claim_expires: z.number().nullable() });

async function stoppedLibrary(fakeAiAddress: string): Promise<Uint8Array> {
  const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress });

  try {
    await instance.setUp();
    await saveProvider(instance);

    const waiting = await storedItem(instance.core.db);
    const running = await storedItem(instance.core.db);

    instance.database.exec(
      "insert into jobs (kind, item_id, state, next_attempt_at, claim_expires, attempts, stale_requeues) values ('digest', ?, 'queued', 0, null, 0, 0), ('digest', ?, 'running', 0, ?, 0, 0)",
      waiting,
      running,
      Date.now() + HOUR_MS,
    );

    return await snapshotDatabase(instance.databaseFile);
  } finally {
    await instance.close();
  }
}

describe("the job loop of the container", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does the scheduled work once a minute", async () => {
    const instance = await Instance.start();

    try {
      releaseClaim(instance, "sweep");
      vi.advanceTimersByTime(59_999);
      await setTimeout(EARLY_WORK_MS);
      assert.deepEqual(claims(instance, "sweep"), []);
      vi.advanceTimersByTime(1);
      await until(
        "the scheduled work started",
        () => claims(instance, "sweep"),
        ({ length }) => length === 1,
      );
    } finally {
      await instance.close();
    }
  });

  it("looks for a job that became due every 5 seconds", async () => {
    const instance = await Instance.start();

    try {
      await instance.setUp();
      const itemId = await storedItem(instance.core.db);

      instance.database.exec(
        "insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('digest', ?, 'queued', 0, 0, 0)",
        itemId,
      );
      const untouched = () =>
        instance.database.rowCount(
          "jobs",
          "state = 'queued' and attempts = 0 and next_attempt_at = 0",
        );

      assert.equal(untouched(), 1);
      vi.advanceTimersByTime(4999);
      await setTimeout(EARLY_WORK_MS);
      assert.equal(untouched(), 1);
      vi.advanceTimersByTime(1);
      await until("the due job was taken", untouched, (left) => left === 0);
    } finally {
      await instance.close();
    }
  });

  it("stays stopped when the stop comes while it is still starting", async () => {
    const instance = await Instance.start();

    try {
      const ports = () => instance.core;
      const loop = new JobLoop(ports, ports);
      const timers = vi.getTimerCount();
      const starting = loop.start();

      await loop.stop();
      await starting;

      assert.equal(vi.getTimerCount(), timers);
    } finally {
      await instance.close();
    }
  });

  it("takes over the job that the last process was running, and holds the claims it makes itself, when it starts", async () => {
    const model = await silent();
    const snapshot = await stoppedLibrary(model.url);
    const started = Date.now();
    const instance = await Instance.start({
      snapshot,
      secretKey: SECRET_KEY,
      fakeAiAddress: model.url,
    });

    try {
      await until("both jobs ask the model", model.open, (open) => open === 2);

      const held = instance.database
        .rows(JobSchema, "select state, claim_expires from jobs where kind = 'digest'")
        .map(({ state, claim_expires }) => [state, (claim_expires ?? 0) > started]);

      assert.deepEqual(held, [
        ["running", true],
        ["running", true],
      ]);
      assert.equal(model.open(), 2);
      vi.advanceTimersByTime(5000);
      await setTimeout(EARLY_WORK_MS);
      assert.equal(model.open(), 2);
    } finally {
      await model.stop();
      await instance.close();
    }
  });

  it("ends the stored jobs of kinds that ask for nothing any more, with their Grok Bot tasks, and goes on to the next job", async () => {
    const instance = await Instance.start();

    try {
      await instance.setUp();

      const itemId = await storedItem(instance.core.db);

      instance.database.script(`
        insert into topics (id, key, name) values (1, 'boats', 'Boats'), (2, 'cars', 'Cars');
        insert into jobs (id, kind, item_id, topic_id, state, next_attempt_at, claim_expires, wait_reason, attempts, stale_requeues) values
          (1, 'proposals', null, null, 'queued', 0, null, null, 0, 0),
          (2, 'topic_proposals', null, null, 'running', 0, 1, null, 2, 0),
          (3, 'disagreement_proposals', null, null, 'queued', 0, null, 'grok-bot', 1, 0),
          (4, 'topic_overview', null, 1, 'queued', 0, null, 'grok-bot', 1, 0),
          (5, 'topic_overview', null, 2, 'running', 0, 1, null, 2, 0),
          (6, 'digest', ${String(itemId)}, null, 'queued', 0, null, null, 0, 0);
        insert into ai_tasks (id, kind, job_id, inputs, context, input_revision, executor, sent_at, answered_at, result, deadline, state, purpose) values
          (1, 'topic_proposals', 2, '', '{"names":[{"id":1,"name":"Boats"}]}', 0, 'grok-bot', 1, 2, '{"merges":[]}', 9e15, 'running', 'work'),
          (2, 'disagreement_proposals', 3, '{"topics":[]}', '[]', 0, 'grok-bot', 1, null, null, 9e15, 'running', 'work'),
          (3, 'topic_overview', 4, 'A summary.', '{"current":"The old overview."}', 0, 'grok-bot', 1, null, null, 9e15, 'running', 'work');`);
      instance.core.jobs.wake();
      await until(
        "every job ended",
        () => instance.database.rowCount("jobs", "state <> 'done'"),
        (left) => left === 0,
      );

      assert.equal(
        instance.database.rowCount(
          "ai_tasks",
          "state = 'failed' and inputs = '' and context is null and result is null",
        ),
        3,
      );
    } finally {
      await instance.close();
    }
  });
});
