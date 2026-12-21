import assert from "node:assert/strict";
import { it } from "node:test";

import { sameLibraryOpen, underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { checkRow, claimedRun } from "../src/features/x/core/x-check-state.ts";
import { checkedUnderLease } from "../src/features/x/core/x-check.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedBy, appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { claimOf } from "./x-lease-evicted.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY, heldWithdrawal } from "./x-withdraw-fixtures.ts";

it("keeps Check now running when Restore has temporarily emptied the library", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const run = startedRun(instance);
  const busy = await instance.send("POST", "/api/settings/x-api/check");
  assert.equal(busy.status, 200);
  assert.equal((await checkRow(db, "manual"))?.run, run.fence.run);
  const cursor = "1000000000000000001";

  instance.database.exec("update x_checks set cursor = ? where id = 2", cursor);
  instance.database.exec(HOLD_LIBRARY);
  const row = await checkRow(db, "manual");

  assert.ok(row);
  const now = Date.now();

  await underCheckLease(db, now, (lease) => checkedUnderLease(instance.core, now, lease));
  const held = await checkRow(db, "manual");

  assert.equal(held?.state, "running");
  assert.equal(held.cursor, cursor);
  assert.equal(held.touchedAt, row.touchedAt);
  instance.database.exec(RELEASE_LIBRARY);
  const id = "1000000000000000991";

  insertedXItem(instance, id);
  const answer = await appliedUnderLease(instance, [{ id, action: "delete" }], now, null, run);

  assert.deepEqual(answer, { kind: "applied", removed: 1, refreshed: 0 });
  run.end();
});

(["batch", "delete"] as const).forEach((during) => {
  it(`keeps committed counts when Restore starts during the ${during} and the result is replayed`, async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    t.after(() => instance.close());
    await instance.setUp();
    const id = "1000000000000000992";
    const item = insertedXItem(instance, id);
    const run = startedRun(instance);
    const withdraw = () =>
      appliedUnderLease(instance, [{ id, action: "delete" }], Date.now(), null, run);
    const held = await heldWithdrawal(t, instance, item, { during, withdraw });

    assert.deepEqual(held.answer, { kind: "held" });
    assert.deepEqual(run.counts(), { removed: 1, refreshed: 0 });
    assert.deepEqual(await withdraw(), { kind: "applied", removed: 1, refreshed: 0 });
    run.end();
  });
});

it("refuses both check starts during Restore and allows a scheduled claim after release", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const now = Date.now();
  const claim = claimOf(now, 0);
  const start = () => underCheckLease(db, now, (lease) => claimedRun(db, claim, lease));

  instance.database.exec(HOLD_LIBRARY);
  const answer = await instance.send("POST", "/api/settings/x-api/check");
  assert.equal(answer.status, 503);
  assert.equal(await checkRow(db, "manual"), undefined);
  assert.equal(await start(), "refused");
  assert.equal(await checkRow(db, "schedule"), undefined);
  instance.database.exec(RELEASE_LIBRARY);
  assert.equal(await start(), "claimed");
});

it("refuses an empty plan after another check takes the lease", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const now = Date.now();
  const run = startedRun(instance);
  const apply = appliedBy(instance, [], now, run.fence);

  await underCheckLease(db, now, async (first) => {
    const current = await underCheckLease(db, now + 16 * 60_000, apply);
    assert.deepEqual(current, { kind: "applied" });
    assert.deepEqual(await apply(first), { kind: "held" });
  });
  run.end();
});

it("leaves Check now running when Restore starts just after takeover", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const run = startedRun(instance);
  const now = Date.now();

  instance.database.exec(
    `create trigger restore_after_takeover after update of touched_at on x_checks
      when new.trigger = 'manual' and new.state = 'running'
      begin ${HOLD_LIBRARY}; end`,
  );
  const tick = (at: number) =>
    underCheckLease(db, at, (lease) => checkedUnderLease(instance.core, at, lease));

  await tick(now);
  assert.equal(instance.database.rowCount("restores", "id = 1"), 1);
  assert.equal((await checkRow(db, "manual"))?.state, "running");
  instance.database.exec("drop trigger restore_after_takeover");
  instance.database.exec(RELEASE_LIBRARY);
  await tick(now + 60_000);
  assert.equal((await checkRow(db, "manual"))?.state, "done");
  run.end();
});

it("cannot claim a lease when the database has no library identity", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  instance.database.exec("delete from database_identity");
  const claim = () =>
    underCheckLease(instance.core.db, Date.now(), (lease) =>
      sameLibraryOpen(instance.core.db, lease),
    );
  assert.equal(await claim(), null);
  assert.equal(instance.database.rowCount("scheduled_runs", "task glob 'x-check-lease:*'"), 0);
  instance.database.exec("insert into database_identity (id, value) values (1, 'restored')");
  assert.equal(await claim(), true);
});
