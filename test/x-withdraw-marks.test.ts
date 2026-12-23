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
import { JOB, savedPost, xAnswering } from "./x-check-fixtures.ts";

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
