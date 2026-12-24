import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteUpdateBase } from "drizzle-orm/sqlite-core";

import { xChecks } from "../src/core/kernel/schema.ts";
import { checkRow } from "../src/features/x/core/x-check-state.ts";
import { runXCheck } from "../src/features/x/core/x-check.ts";
import type { Instance } from "./instance.ts";
import { TARGETS, marked, readingState, storePercent, storedReading } from "./reading-fixtures.ts";
import {
  JOB,
  checkedInstance,
  limitedToOnePost,
  savedPost,
  xAnswering,
} from "./x-check-fixtures.ts";

const GONE = "1000000000000000801";
const BUSY = { post: "1000000000000000811", quoted: "1000000000000000711" };
const SAME = { post: "1000000000000000821", quoted: "1000000000000000721" };
const LATER = { post: "1000000000000000831", reply: "1000000000000000832" };
const REMOVED = [GONE, BUSY.quoted, SAME.quoted, LATER.reply];

function markedDuringWithdrawal(t: TestContext, instance: Instance, busy: number, times: number) {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let left = times;
  let marking = false;

  t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const withdraws = args[0].some((query) => {
      if (!is(query, SQLiteUpdateBase)) return false;

      const { sql, params } = query.toSQL();

      return sql.startsWith('update "items"') && params.includes(busy);
    });

    if (withdraws && !marking && left > 0) {
      marking = true;
      left -= 1;

      const { revision: itemRevision } = await storedReading(db, busy);
      const { status } = await marked(instance, busy, { read: true, itemRevision });

      assert.equal(status, 200);
      marking = false;
    }

    return batch(...args);
  });

  return () => left;
}

const SCHEDULED = {
  id: 1,
  trigger: "schedule",
  run: "scheduled",
  jobName: "threadsift",
} as const;

const STARTS = {
  "Daily check": {
    trigger: "schedule",
    start: async ({ core }: Instance, now: number) => {
      await core.db.insert(xChecks).values({
        ...SCHEDULED,
        state: "running",
        jobId: JOB,
        startedAt: now,
        touchedAt: now,
        ids: REMOVED.length,
      });
      await runXCheck(core, now);
    },
  },
  "Check now": {
    trigger: "manual",
    start: async (instance: Instance, now: number) => {
      await instance.core.db.insert(xChecks).values({
        ...SCHEDULED,
        state: "done",
        startedAt: now,
        touchedAt: now,
        endedAt: now,
      });

      const { status } = await instance.send("POST", "/api/settings/x-api/check");

      assert.equal(status, 200);
    },
  },
} as const;

async function checkedNow(instance: Instance) {
  assert.equal((await instance.send("POST", "/api/settings/x-api/check")).status, 200);

  return checkRow(instance.core.db, "manual");
}

it("keeps the owner's Note when the Daily check removes the post of the Item", async (t) => {
  const instance = await checkedInstance(t, { removed: REMOVED });
  const item = await savedPost(instance, GONE);
  const note = { body: "Mine, not X content.", revision: 0 };

  assert.equal((await instance.send("PUT", `/api/items/${String(item)}/note`, note)).status, 200);
  await STARTS["Daily check"].start(instance, Date.now());

  const { postText, note: kept } = await instance.detail(item);

  assert.deepEqual([postText, kept.body], [null, note.body]);
});

it("keeps a post that X answers Check now about with another error than a removal", async (t) => {
  const instance = await checkedInstance(t, { unreadable: [GONE] });
  const item = await savedPost(instance, GONE);
  const ended = await checkedNow(instance);

  assert.deepEqual([ended?.state, ended?.looked, ended?.removed], ["done", 1, 0]);
  assert.notEqual((await instance.detail(item)).postText, null);
});

it("refuses a further Check now once the day's spend reached the check limit", async (t) => {
  const instance = await checkedInstance(t);

  await savedPost(instance, GONE);
  await limitedToOnePost(instance);
  t.mock.timers.enable({ apis: ["Date"], now: new Date().setUTCHours(12, 0, 0, 0) });
  assert.equal((await checkedNow(instance))?.state, "done");

  const second = await checkedNow(instance);

  assert.deepEqual([second?.state, second?.reason], ["failed", "over-limit"]);
});

it("starts the Daily check again on the next UTC day after one finished, and not before", async (t) => {
  const instance = await checkedInstance(t);
  const { core } = instance;
  const beforeMidnight = Date.UTC(2030, 0, 1, 23, 58);
  const afterMidnight = Date.UTC(2030, 0, 2, 0, 1);
  const finished = {
    ...SCHEDULED,
    startedAt: beforeMidnight,
    touchedAt: beforeMidnight,
    endedAt: beforeMidnight,
  };

  await savedPost(instance, GONE);
  await core.db.insert(xChecks).values({ ...finished, state: "done" });
  await runXCheck(core, Date.UTC(2030, 0, 1, 23, 59));
  assert.equal((await checkRow(core.db, "schedule"))?.run, SCHEDULED.run);

  await runXCheck(core, afterMidnight);
  assert.equal((await checkRow(core.db, "schedule"))?.startedAt, afterMidnight);
});

for (const target of TARGETS) {
  for (const [name, { trigger, start }] of Object.entries(STARTS)) {
    it(`${target.name} finishes a ${name} that two marks of one Item stopped, at its next step and with every removal counted once`, async (t) => {
      const { instance } = await target(t);
      const { core } = instance;
      const { db } = core;

      await xAnswering(t, instance, REMOVED);

      const gone = await savedPost(instance, GONE);
      const busy = await savedPost(instance, BUSY.post, BUSY);
      const same = await savedPost(instance, SAME.post, SAME);
      const later = await savedPost(instance, LATER.post, { replies: [LATER.reply] });
      const states = () => Promise.all([gone, busy, same, later].map((id) => readingState(db, id)));

      await storePercent(db, gone, 100);
      await Promise.all([same, later].map((id) => storePercent(db, id, 40)));

      const { generation } = await storedReading(db, later);
      const left = markedDuringWithdrawal(t, instance, busy, 2);
      const now = Date.now();

      await start(instance, now);

      const stopped = await checkRow(db, trigger);

      assert.deepEqual([stopped?.state, stopped?.removed, left()], ["running", 1, 0]);
      assert.deepEqual(await states(), ["Read", "Read", "Started 40", "Started 40"]);
      await runXCheck(core, now + 61_000);

      const ended = await checkRow(db, trigger);

      assert.deepEqual([ended?.state, ended?.removed, ended?.refreshed], ["done", 4, 0]);
      assert.deepEqual(await states(), ["Read", "Unread", "Unread", "Started 40"]);
      assert.equal((await storedReading(db, later)).generation, generation);
    });
  }
}
