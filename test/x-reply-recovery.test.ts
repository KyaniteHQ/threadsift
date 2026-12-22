import assert from "node:assert/strict";
import { it } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";

import { Instance } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

(["hold", "conflicts", "expiry", "replacement"] as const).forEach((event) => {
  it(`retries a reply withdrawal after ${event} without counting it twice`, async (t) => {
    const instance = await Instance.start();
    t.after(() => instance.close());
    await instance.setUp();
    const item = insertedXItem(instance, "1010000000000000061");
    const id = "1010000000000000062";
    const { database } = instance;
    database.exec(
      "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, kept) select id, 'x', generation, 0, ?, 0, 'comment', 1, 0 from items where id = ?",
      id,
      item,
    );
    const revision = () =>
      database.count("select revision as n from item_revisions where item_id = ?", item);
    const before = revision();
    const run = startedRun(instance);
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    let reads = 0;
    const wrapper = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
      if (
        !args[0].some(
          (query) =>
            is(query, SQLiteSelectBase) && query.toSQL().sql.includes('join "item_revisions"'),
        )
      ) {
        return batch(...args);
      }
      reads += 1;
      if (event === "hold") database.exec(HOLD_LIBRARY);
      const rows = await batch(...args);
      if (event === "replacement") {
        database.exec("update database_identity set value = ?", crypto.randomUUID());
      } else if (event !== "hold") {
        database.exec("update items set title = ? where id = ?", String(reads), item);
      }
      return rows;
    });
    const withdraw = (deadline?: number) =>
      appliedUnderLease(instance, [{ id, action: "delete" }], Date.now(), null, run, deadline);

    assert.deepEqual(await withdraw(event === "expiry" ? 0 : undefined), { kind: "held" });
    assert.equal(reads, event === "conflicts" ? 2 : 1);
    assert.deepEqual(run.counts(), { removed: 0, refreshed: 0 });
    assert.equal(database.rowCount("thread_comments", "id = ?", id), 1);
    if (event === "replacement") assert.equal(revision(), before);
    wrapper.mock.restore();
    if (event === "hold") database.exec(RELEASE_LIBRARY);
    assert.deepEqual(await withdraw(), { kind: "applied", removed: 1, refreshed: 0 });
    assert.equal(database.rowCount("thread_comments", "id = ?", id), 0);
    run.end();
  });
});
