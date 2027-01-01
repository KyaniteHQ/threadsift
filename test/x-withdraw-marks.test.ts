import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { X_API_POST_MICROS, X_API_USAGE_READ_MICROS } from "../src/core/contract/x-api-contract.ts";
import { highlights, xApiSpend, xChecks } from "../src/core/schema/schema.ts";
import { utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { checkReserved, checkSpentOn } from "../src/features/x/core/x-check-spend.ts";
import { checkRow } from "../src/features/x/core/x-check-state.ts";
import { runXCheck } from "../src/features/x/core/x-check.ts";
import type { Instance } from "./instance.ts";
import { container, opens, storedVersions } from "./reading-fixtures.ts";
import {
  JOB,
  SCHEDULED,
  checkedByX,
  checkedInstance,
  limitedToOnePost,
  savedPost,
  xAnswering,
} from "./x-check-fixtures.ts";

const GONE = "1000000000000000801";
const BUSY = { post: "1000000000000000811", quoted: "1000000000000000711" };
const SAME = { post: "1000000000000000821", quoted: "1000000000000000721" };
const LATER = { post: "1000000000000000831", reply: "1000000000000000832" };
const STAYS = "1000000000000000833";
const REMOVED = [GONE, BUSY.quoted, SAME.quoted, LATER.reply];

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

it("asks X about a reply that only a Highlight still names, and removes that Highlight", async (t) => {
  const instance = await checkedInstance(t, { removed: [LATER.reply] });
  const item = await savedPost(instance, LATER.post, { replies: [LATER.reply, STAYS] });

  await instance.core.db.insert(highlights).values(
    [LATER.reply, STAYS].map((commentId) => ({
      itemId: item,
      commentId,
      exact: "words",
      prefix: "",
      suffix: "",
      hint: 0,
      status: "gone" as const,
      createdAt: 1,
    })),
  );
  instance.database.exec("delete from thread_comments where item_id = ?", item);

  const ended = await checkedNow(instance);

  assert.deepEqual([ended?.state, ended?.looked, ended?.removed], ["done", 3, 1]);
  assert.deepEqual(await instance.core.db.select({ id: highlights.commentId }).from(highlights), [
    { id: STAYS },
  ]);
});

it("refuses a further Check now once the day's spend reached the check limit", async (t) => {
  const instance = await checkedInstance(t);

  await savedPost(instance, GONE);
  await limitedToOnePost(instance);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date().setUTCHours(12, 0, 0, 0) });
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  assert.equal((await checkedNow(instance))?.state, "done");

  const second = await checkedNow(instance);

  assert.deepEqual([second?.state, second?.reason], ["failed", "over-limit"]);
});

it("lets only one of two reservations sent at once pass when both together pass the check limit", async (t) => {
  const { core } = await checkedInstance(t);
  const now = Date.now();
  const day = utcDayOf(now);
  const both = await underCheckLease(core.db, now, (lease) =>
    Promise.all([1, 2].map(() => checkReserved(core.db, day, 700, 1000, lease))),
  );

  assert.deepEqual(both?.toSorted(), ["over-limit", "reserved"]);
  assert.equal(await checkSpentOn(core.db, day), 700);
});

it("counts only the posts that X answered Check now about, not the removed ones", async (t) => {
  const instance = await checkedInstance(t, { removed: [GONE, LATER.post] });

  await savedPost(instance, GONE);
  await savedPost(instance, LATER.post);
  await savedPost(instance, SAME.post);

  const ended = await checkedNow(instance);

  assert.deepEqual([ended?.looked, ended?.removed], [3, 2]);
  assert.equal(
    instance.database.count("select sum(check_micros) as n from x_api_spend"),
    X_API_POST_MICROS,
  );
});

it("asks about the same posts again when Check now stopped before their removal", async (t) => {
  const instance = await checkedInstance(t, { removed: [SAME.quoted] });
  const { db } = instance.core;
  const item = await savedPost(instance, SAME.post, SAME);
  const batch = db.batch.bind(db);
  const edited = vi.spyOn(db, "batch").mockImplementation(async (...args) => {
    const rows = await batch(...args);

    instance.database.exec("update item_revisions set revision = revision + 1");

    return rows;
  });
  const stopped = await checkedNow(instance);

  edited.mockRestore();
  assert.deepEqual([stopped?.state, stopped?.looked, stopped?.cursor], ["running", 0, null]);
  await runXCheck(instance.core, Date.now() + HOUR_MS);

  const ended = await checkRow(db, "manual");

  assert.deepEqual([ended?.state, ended?.removed], ["done", 1]);
  assert.deepEqual((await instance.detail(item)).quoteChain, []);
});

it("goes on with the next post, by its time and not by its text, when Check now had stopped at the check limit", async (t) => {
  const early = "999999999999999801";
  const instance = await checkedInstance(t, { removed: [GONE] });

  await savedPost(instance, early);

  const gone = await savedPost(instance, GONE);

  await limitedToOnePost(instance);

  const stopped = await checkedNow(instance);

  assert.deepEqual(
    [stopped?.reason, stopped?.ids, stopped?.looked, stopped?.cursor],
    ["over-limit", 2, 1, early],
  );
  instance.database.exec("delete from x_api_spend");

  const resumed = await checkedNow(instance);

  assert.deepEqual([resumed?.ids, resumed?.looked, resumed?.removed], [1, 1, 1]);
  assert.equal((await instance.detail(gone)).postText, null);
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

it("starts the Daily check of a new UTC day although the last one ended after midnight", async (t) => {
  const instance = await checkedInstance(t);
  const { core } = instance;
  const startedAt = Date.UTC(2030, 0, 1, 23, 58);
  const endedAt = Date.UTC(2030, 0, 2, 0, 1);

  await savedPost(instance, GONE);
  await core.db
    .insert(xChecks)
    .values({ ...SCHEDULED, startedAt, touchedAt: endedAt, endedAt, state: "done" });
  await runXCheck(core, endedAt + MINUTE_MS);

  assert.equal((await checkRow(core.db, "schedule"))?.startedAt, endedAt + MINUTE_MS);
});

it("tries a failed Daily check again after one hour, and not before", async (t) => {
  const instance = await checkedInstance(t);
  const { core } = instance;
  const failedAt = Date.UTC(2030, 0, 1, 12);
  const times = { startedAt: failedAt - 1, touchedAt: failedAt, endedAt: failedAt };

  await savedPost(instance, GONE);
  await core.db
    .insert(xChecks)
    .values({ ...SCHEDULED, ...times, state: "failed", reason: "api-unreachable" });

  const startedAt = async (now: number) => {
    await runXCheck(core, now);

    return (await checkRow(core.db, "schedule"))?.startedAt;
  };

  assert.equal(await startedAt(failedAt + HOUR_MS - 1), times.startedAt);
  assert.equal(await startedAt(failedAt + HOUR_MS), failedAt + HOUR_MS);
});

for (const [name, { trigger, start }] of Object.entries(STARTS)) {
  it(`a ${name} removes every gone post and keeps which Items were opened`, async (t) => {
    const { instance } = await container(t);
    const { db } = instance.core;

    await xAnswering(t, instance, { removed: REMOVED });

    const gone = await savedPost(instance, GONE);
    const busy = await savedPost(instance, BUSY.post, BUSY);
    const same = await savedPost(instance, SAME.post, SAME);
    const later = await savedPost(instance, LATER.post, { replies: [LATER.reply, STAYS] });
    const opened = () =>
      Promise.all([gone, busy, same, later].map(async (id) => (await instance.detail(id)).opened));

    await opens(instance, gone);
    await opens(instance, later);

    const { generation } = await storedVersions(db, later);

    await start(instance, Date.now());

    const ended = await checkRow(db, trigger);

    assert.deepEqual([ended?.state, ended?.removed, ended?.refreshed], ["done", 4, 0]);
    assert.deepEqual(await opened(), [true, false, false, true]);
    assert.equal((await storedVersions(db, later)).generation, generation);
    assert.equal(instance.database.rowCount("thread_comments"), 1);
  });
}

it("releases once what an ended Daily check left reserved, and takes the reservation before it pays for the balance", async (t) => {
  const heldWhenAsked: Array<number> = [];
  const { instance, sent } = await checkedByX(t, {
    balance: () => {
      heldWhenAsked.push(instance.database.count("select reserved_micros as n from x_checks"));

      return 5;
    },
  });
  const { core } = instance;
  const at = Date.UTC(2030, 0, 1, 12);
  const day = utcDayOf(at);
  const reservedMicros = 900_000;

  await core.db.insert(xApiSpend).values({ day, checkMicros: 2 * reservedMicros });
  await core.db.insert(xChecks).values({
    ...SCHEDULED,
    state: "done",
    startedAt: at,
    touchedAt: at,
    endedAt: at,
    reservedMicros,
    reservedDay: day,
    balanceMicros: 5_000_000,
  });

  const asks = () => sent.filter((call) => call.endsWith("/credits")).length;

  await runXCheck(core, at + MINUTE_MS);

  const counted = await checkSpentOn(core.db, day);

  assert.deepEqual([asks(), counted], [1, reservedMicros + X_API_USAGE_READ_MICROS]);
  await runXCheck(core, at + 2 * MINUTE_MS);
  assert.deepEqual([asks(), await checkSpentOn(core.db, day)], [1, counted]);
  assert.deepEqual(heldWhenAsked, [0]);
});
