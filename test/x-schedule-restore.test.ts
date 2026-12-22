import assert from "node:assert/strict";
import { it } from "node:test";

import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { due, scopeAfter } from "../src/features/x/core/x-check-slice.ts";
import { checkReserved, checkSpentOn } from "../src/features/x/core/x-check-spend.ts";
import { checkRow, jobNameOf } from "../src/features/x/core/x-check-state.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

it("retries the restored library under a fresh Daily check name within the same day's limit", async (t) => {
  const source = await Instance.start();
  t.after(() => source.close());
  await source.setUp();
  const zip = await exportedZip(source);
  const target = await Instance.start();
  t.after(() => target.close());
  await target.setUp();
  const { db } = target.core;
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  target.database.exec(
    "insert into x_checks (id, trigger, run, state, job_name, job_id, started_at, touched_at, ids, reserved_micros, reserved_day) values (1,'schedule','previous','running','threadsift-original','123',?,?,1,70,?)",
    now,
    now,
    day,
  );
  target.database.exec("insert into x_api_spend (day, check_micros) values (?, 70)", day);
  await startedRestore(target, zip);
  await restoredDone(target);
  const previous = await checkRow(db, "schedule");
  assert.equal(due(previous, now), true);
  assert.notEqual(jobNameOf(previous), "threadsift-original");
  assert.deepEqual(scopeAfter(previous, now), { slice: "all", bound: null });
  assert.equal(await checkSpentOn(db, day), 70);
  const reserve = (amount: number) =>
    underCheckLease(db, now, (lease) => checkReserved(db, day, amount, 100, lease));
  assert.equal(await reserve(31), "over-limit");
  assert.equal(await reserve(30), "reserved");
  assert.equal(await checkSpentOn(db, day), 100);
});

it("rechecks a replacement library even when the previous Daily check finished", async (t) => {
  const source = await Instance.start();
  t.after(() => source.close());
  await source.setUp();
  const zip = await exportedZip(source);

  const cases = [
    [1, "all"],
    [0, "all"],
    [2, "old"],
    [1, "recent"],
  ] as const;
  await Promise.all(
    cases.map(async ([ids, slice]) => {
      const target = await Instance.start();
      t.after(() => target.close());
      await target.setUp();
      const now = Date.now();
      target.database.exec(
        "insert into x_checks (id, trigger, run, state, job_name, started_at, touched_at, ended_at, ids, slice, bound) values (1,'schedule','previous','done','threadsift-original',?,?,?,?,?,?)",
        now,
        now,
        now,
        ids,
        slice,
        slice === "all" ? null : "1010000000000000056",
      );
      await startedRestore(target, zip);
      await restoredDone(target);
      const previous = await checkRow(target.core.db, "schedule");
      assert.equal(previous, undefined, `${slice} with ${String(ids)} ids`);
      assert.equal(due(previous, now), true);
    }),
  );
});

it("distinguishes a Restore hold from a full Daily check budget", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const now = Date.now();
  const reserve = (amount: number) =>
    underCheckLease(db, now, (lease) => checkReserved(db, "2026-12-21", amount, 30, lease));
  instance.database.exec(HOLD_LIBRARY);
  assert.equal(await reserve(31), "lost");
  assert.equal(await reserve(30), "lost");
  instance.database.exec(RELEASE_LIBRARY);
  assert.equal(await reserve(31), "over-limit");
  assert.equal(await reserve(30), "reserved");
});
