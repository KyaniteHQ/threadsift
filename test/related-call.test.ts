import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { eq, sql } from "drizzle-orm";

import { WORK, expireAiTasks, insertTask, recoverCall } from "../src/core/kernel/ai-task-rows.ts";
import { admissionFor, ownedCall } from "../src/core/kernel/job-single-call.ts";
import type { Admission } from "../src/core/kernel/job-single-call.ts";
import { jobs } from "../src/core/kernel/schema.ts";
import { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { cancelledWait } from "./related-call-cli.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

type Database = Instance["core"]["db"];

async function container(t: TestContext) {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  return instance.core.db;
}

async function worker(t: TestContext) {
  return (await workerRestore(t)).target.core.db;
}

async function opened(db: Database) {
  await db.run(
    sql`insert into items(id,source,kind,normalized_url,original_url,saved_at) values(1,'x','x-post','url','url',1)`,
  );
  await db.run(
    sql`insert into jobs(id,kind,item_id,state,next_attempt_at,claim_expires,single_call) values(901,'related_pick',1,'running',1,${Date.now() + 60_000},'unspent')`,
  );
}

const owner = {
  singleCall: true,
  job: { id: 901, attempts: 0, attemptSupplied: null, attemptGeneration: null },
};
function nextCall() {
  const admission = admissionFor(owner);
  assert.ok(admission);
  return admission;
}
function start(db: Database, admission: Admission) {
  return insertTask(
    db,
    {
      ...WORK,
      inputs: "",
      kind: "related_pick",
      executor: "http",
      attempts: admission.job.attempts + 1,
      inputRevision: 1,
      deadline: Date.now() + 60_000,
      itemId: 1,
      jobId: 901,
      context: admission.context,
      callbackHash: null,
      provider: null,
      model: null,
    },
    ownedCall({ ...owner, job: admission.job }),
    admission,
  );
}
const refusal = { reason: "timeout", status: null } as const;
const state = async (db: Database) =>
  (
    await db
      .select({
        single_call: jobs.singleCall,
        active: sql<number>`(select count(*) from ai_tasks where job_id=901 and state='running')`,
      })
      .from(jobs)
      .where(eq(jobs.id, 901))
  )[0];

for (const target of [container, worker]) {
  it(`${target.name} keeps a replacement Related pick's only call for the winner, including after a repeated refund`, async (t) => {
    const db = await target(t);
    await opened(db);
    const first = nextCall();
    assert.ok(await start(db, first));
    assert.equal(await start(db, nextCall()), null);
    await expireAiTasks(db, Date.now() + 120_000);
    await recoverCall(db, first, await cancelledWait());
    assert.deepEqual({ ...(await state(db)) }, { single_call: "unspent", active: 0 });
    const second = nextCall();
    assert.ok(await start(db, second));
    await recoverCall(db, first, refusal);
    assert.deepEqual({ ...(await state(db)) }, { single_call: "spent", active: 1 });
    await db.run(sql`update jobs set attempts=1 where id=901`);
    await recoverCall(db, second, refusal);
    assert.deepEqual({ ...(await state(db)) }, { single_call: "spent", active: 0 });
  });
}

const schedules = ["abort", "lost", "lost twice", "cleanup aborted"] as const;
type Schedule = (typeof schedules)[number];

async function interrupted(t: TestContext, db: Database, schedule: Schedule) {
  const batch = db.batch.bind(db);
  let calls = 0;
  const wrapper = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    calls += 1;
    if ((calls === 1 && schedule === "abort") || (calls === 2 && schedule === "cleanup aborted")) {
      throw new Error("before commit");
    }
    const rows = await batch(...args);
    if (calls === 1 || (calls === 2 && schedule === "lost twice")) throw new Error("after commit");
    return rows;
  });
  try {
    await assert.rejects(
      start(db, nextCall()),
      schedule === "abort" ? /before commit/u : /after commit/u,
    );
    assert.equal(calls, schedule === "lost twice" || schedule === "cleanup aborted" ? 3 : 2);
  } finally {
    wrapper.mock.restore();
  }
  assert.deepEqual(await state(db), { single_call: "unspent", active: 0 });
}

for (const target of [container, worker]) {
  it(`${target.name} retries a replacement Related pick once when the insert or its recovery loses a reply`, async (t) => {
    const db = await target(t);
    await opened(db);
    const pairs = schedules.flatMap((first) => schedules.map((second) => [first, second]));
    await inOrder(pairs, async (pair) => {
      await inOrder(pair, (schedule) => interrupted(t, db, schedule));
      const winner = nextCall();
      assert.ok(await start(db, winner));
      assert.equal(await start(db, nextCall()), null);
      await recoverCall(db, winner, refusal);
    });
  });
}

async function lateInsert(t: TestContext, db: Database, takeover: boolean) {
  const batch = db.batch.bind(db);
  const release = Promise.withResolvers<void>();
  let late: Promise<unknown> | undefined;
  const wrapped = t.mock.method(db, "batch", (...args: Parameters<typeof batch>) => {
    wrapped.mock.restore();
    late = release.promise.then(() => batch(...args));
    throw new Error("no reply");
  });
  await assert.rejects(start(db, nextCall()), /no reply/u);
  assert.ok(late);
  assert.deepEqual(await state(db), { single_call: "unspent", active: 0 });
  if (takeover) await db.run(sql`update jobs set attempts=attempts+1 where id=901`);
  release.resolve();
  if (takeover) {
    await assert.rejects(late, /guards_write|ok <> 0/u);
    assert.deepEqual(await state(db), { single_call: "unspent", active: 0 });
  } else {
    await late;
    assert.equal(await start(db, nextCall()), null);
    assert.deepEqual(await state(db), { single_call: "spent", active: 1 });
  }
}

for (const target of [container, worker]) {
  it(`${target.name} keeps a late admission spent and refuses a late insert after takeover`, async (t) => {
    const db = await target(t);
    await opened(db);
    await lateInsert(t, db, true);
    await db.run(sql`update jobs set attempts=2 where id=901`);
    const last = admissionFor({ singleCall: true, job: { ...owner.job, attempts: 2 } });
    assert.ok(last);
    assert.ok(await start(db, last));
    await recoverCall(db, last, refusal);
    assert.deepEqual(await state(db), { single_call: "unspent", active: 0 });
    await db.run(sql`update jobs set attempts=0 where id=901`);
    await lateInsert(t, db, false);
  });
}
