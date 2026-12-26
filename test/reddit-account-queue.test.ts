import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import type { ClaimedRow } from "../src/core/jobs/job-outcome.ts";
import { redditClosing, takeTurn } from "../src/features/reddit/core/reddit-account-queue.ts";
import { recordWindow } from "../src/features/reddit/core/reddit-account-states.ts";
import type { AccountSession } from "../src/features/reddit/core/reddit-account-states.ts";
import type { Instance } from "./instance.ts";
import {
  LATER,
  accountInstance,
  SESSION,
  account,
  claimedJob,
  connect,
  fetchJob,
} from "./reddit-account-fixtures.ts";

describe("one fill takes the Reddit account at a time, oldest first", () => {
  let instance: Instance;

  const database = () => instance.core.db;

  const claims = new Map<number, ClaimedRow>();

  async function claimed(id: number): Promise<ClaimedRow> {
    const held = claims.get(id) ?? (await claimedJob(instance, id));

    claims.set(id, held);

    return held;
  }

  async function take(id: number, now: number) {
    return takeTurn(database(), await claimed(id), now);
  }

  beforeAll(async () => {
    instance = await accountInstance();
  });

  beforeEach(async () => {
    claims.clear();
    instance.database.exec("delete from reddit_account");
    instance.database.exec("delete from jobs");
    instance.database.exec("delete from items");
    await connect(instance, SESSION);
    fetchJob(instance, 1, { state: "queued", waitReason: null, dueAt: LATER });
    fetchJob(instance, 2, { state: "queued", waitReason: "reddit-limit", dueAt: LATER });
    fetchJob(instance, 3, { state: "queued", waitReason: "reddit-limit", dueAt: LATER });
    instance.database.exec("update reddit_account set queue_head = 2");
    instance.database.exec("update jobs set next_attempt_at = ?", LATER);
  });

  afterAll(() => instance.close());

  it("holds the turn for the job that has it and refuses every other job until it ends", async () => {
    const now = Date.now();

    assert.notEqual(await take(1, now), null);
    assert.notEqual(await take(1, now), null);
    assert.equal(await take(2, now), null);
    assert.equal(await take(3, now), null);
    assert.equal(account(instance)[0]?.busy_job, 1);
  });

  it("refuses a newer job while the oldest waiting job is open", async () => {
    const now = Date.now();

    assert.equal(await take(3, now), null);
    assert.notEqual(await take(2, now), null);
    assert.equal(account(instance)[0]?.busy_job, 2);
  });

  it("wakes the oldest waiting job, and only that one, when the fill before it ends", async () => {
    const { db } = instance.core;

    assert.notEqual(await take(1, Date.now()), null);

    const [first, ...rest] = redditClosing(db, await claimed(1), { kind: "closed" });

    assert.ok(first !== undefined);
    await db.batch([first, ...rest]);
    assert.deepEqual(
      instance.database.rows(
        z.object({ id: z.number() }),
        "select id from jobs where next_attempt_at < ?",
        LATER,
      ),
      [{ id: 2 }],
    );
    assert.equal(account(instance)[0]?.busy_job, null);
  });

  it("gives the turn of a fill that never ended to the next job after its deadline", async () => {
    const now = Date.now();
    const deadline = (await take(2, now))?.busyUntil;

    assert.equal(deadline, now + 210_000);
    assert.equal(await take(3, deadline - 1), null);
    assert.notEqual(await take(3, deadline), null);
    assert.equal(account(instance)[0]?.busy_job, 3);
  });
});

const NOW = 1_800_000_000_000;

describe("Reddit answers decide when a fetch job may take its next turn", () => {
  let instance: Instance;
  let job: ClaimedRow;
  let session: AccountSession;

  beforeEach(async () => {
    instance = await accountInstance();
    await connect(instance, SESSION);
    fetchJob(instance, 1, { state: "queued", waitReason: null, dueAt: LATER });
    job = await claimedJob(instance, 1);
    const [row] = account(instance);
    assert.ok(row);
    session = { sealedSession: row.sealed_session };
  });
  afterEach(() => instance.close());

  const record = (change: Parameters<typeof recordWindow>[2]) =>
    recordWindow(instance.core.db, session, change, NOW);

  const take = (now: number) => takeTurn(instance.core.db, job, now);

  const waitsUntil = async (end: number) => {
    assert.ok((await take(end - 1)) === null);
    assert.notEqual(await take(end), null);
  };

  it("waits at least 60 seconds after a 429 with a shorter Retry-After", async () => {
    await record({ left: 9, reset: "0", retryAfter: "59", limited: true });
    await waitsUntil(NOW + 60_000);
  });

  it("waits for the longer of the two times that a 429 names", async () => {
    await record({ left: 9, reset: "120", retryAfter: "600", limited: true });
    await waitsUntil(NOW + 600_000);
  });

  it("waits as long as Reddit names after a 429, and an hour at most", async () => {
    await record({ left: 9, reset: "600", retryAfter: null, limited: true });
    await waitsUntil(NOW + 600_000);
    await record({ left: 9, reset: null, retryAfter: "7200", limited: true });
    assert.equal(account(instance)[0]?.limited_until, NOW + 3_600_000);
  });

  it("takes the last request of a window, and then waits for the next window", async () => {
    await record({ left: 1, reset: "120", retryAfter: null, limited: false });
    assert.notEqual(await take(NOW), null);
    await record({ left: 0, reset: "120", retryAfter: null, limited: false });
    await waitsUntil(NOW + 120_000);
  });
});
