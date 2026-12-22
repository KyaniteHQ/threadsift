import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { assert as checkProperty, array, asyncProperty, constantFrom } from "fast-check";

import { WORK, expireAiTasks, insertTask, recoverCall } from "../src/core/kernel/ai-task-rows.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { admissionFor, ownedCall } from "../src/core/kernel/job-single-call.ts";
import type { Admission } from "../src/core/kernel/job-single-call.ts";
import { jobs } from "../src/core/kernel/schema.ts";
import { inOrder } from "./library-fixtures.ts";
export function nextCall(attempts = 0) {
  const admission = admissionFor({
    singleCall: true,
    job: { id: 901, attempts, attemptGeneration: null, attemptSupplied: null },
  });
  assert.ok(admission);
  return admission;
}
export function start(db: Database, admission: Admission) {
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
    ownedCall({ singleCall: true, job: admission.job }),
    admission,
  );
}
export const state = async (db: Database) =>
  (
    await db
      .select({
        single_call: jobs.singleCall,
        active: sql<number>`(select count(*) from ai_tasks where job_id=901 and state='running')`,
      })
      .from(jobs)
      .where(eq(jobs.id, 901))
  )[0];

const event = constantFrom("wait", "send", "refund", "replay", "sweep", "takeover", "restart");
const timeout = { reason: "timeout", status: null } as const;
async function reset(db: Database) {
  await db.run(sql`delete from ai_tasks where job_id=901`);
  await db.run(sql`update jobs set attempts=0,single_call='unspent' where id=901`);
}
async function replay(db: Database, events: ReadonlyArray<string>) {
  await reset(db);
  let attempts = 0;
  let sent = 0;
  let spent = false;
  let waiting: Admission | null = null;
  let previous: Admission | null = null;
  await inOrder([...events, "refund", "send", "send"], async (action) => {
    if (action === "takeover" || action === "restart") {
      attempts++;
      await db.run(sql`update jobs set attempts=${attempts} where id=901`);
    } else if (action === "sweep") {
      await expireAiTasks(db, Date.now() + 120_000);
    } else if (action === "refund" && waiting !== null) {
      await recoverCall(db, waiting, timeout);
      if (waiting.job.attempts === attempts) spent = false;
      previous = waiting;
      waiting = null;
    } else if (action === "replay" && previous !== null) {
      await recoverCall(db, previous, timeout);
    } else if (action === "wait" || action === "send") {
      const ticket = nextCall(attempts);
      const started = await start(db, ticket);
      assert.equal(started !== null, !spent);
      if (started !== null) {
        spent = true;
        if (action === "send") sent++;
        else waiting = ticket;
      }
    }
    assert.ok(sent <= 1);
    assert.equal((await state(db))?.single_call, spent ? "spent" : "unspent");
  });
}
export async function sequences(db: Database, numRuns: number) {
  await checkProperty(
    asyncProperty(array(event, { minLength: 4, maxLength: 12 }), (events) => replay(db, events)),
    { seed: 20_261_222, numRuns },
  );
  await reset(db);
}
