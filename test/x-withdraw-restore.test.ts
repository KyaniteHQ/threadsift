import assert from "node:assert/strict";
import { it } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteDeleteBase } from "drizzle-orm/sqlite-core";

import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  gaveUpInFiles,
  restoredDone,
  settledRestore,
  startedRestore,
  unblockItemFiles,
} from "./restore-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { filedXItem } from "./x-withdraw-fixtures.ts";

it("refuses a planned root withdrawal after Restore reuses the Item id", async (t) => {
  const source = await Instance.start();
  t.after(() => source.close());
  await source.setUp();
  const replacement = "1010000000000000044";
  const restored = await filedXItem(source, insertedXItem(source, replacement));
  const zip = await exportedZip(source);
  const target = await Instance.start();
  t.after(() => target.close());
  await target.setUp();
  const original = "1010000000000000045";
  const id = insertedXItem(target, original);

  assert.equal(id, restored);
  const run = startedRun(target);
  target.database.exec("update x_checks set cursor = ? where id = 2", original);
  const { db } = target.core;
  const batch = db.batch.bind(db);
  let replaced = false;

  t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (
      !replaced &&
      args[0].some(
        (query) =>
          is(query, SQLiteDeleteBase) && query.toSQL().sql.includes('delete from "highlights"'),
      )
    ) {
      replaced = true;
      assert.equal((await target.send("DELETE", `/api/items/${String(id)}`)).status, 204);
      await startedRestore(target, zip);
      await restoredDone(target);
    }

    return batch(...args);
  });

  const remove = (status: string) =>
    appliedUnderLease(target, [{ id: status, action: "delete" }], Date.now(), null, run);
  const stale = await remove(original);

  assert.ok(replaced);
  assert.equal(target.database.rowCount("items", "id = ? and post_text_key is not null", id), 1);
  assert.deepEqual(stale, { kind: "held" });
  assert.equal(target.database.rowCount("x_checks", "id = 2"), 0);
  assert.deepEqual(
    await appliedUnderLease(target, [{ id: replacement, action: "delete" }], Date.now()),
    { kind: "applied", removed: 1, refreshed: 0 },
  );
});

it("forgets an over-limit cursor when Restore writes rows and the owner cancels", async (t) => {
  const source = await Instance.start();
  t.after(() => source.close());
  await source.setUp();
  await filedXItem(source, insertedXItem(source, "1010000000000000055"));
  const zip = await exportedZip(source);
  const target = await Instance.start();
  t.after(() => target.close());
  await target.setUp();
  startedRun(target);
  target.database.exec(
    "update x_checks set state = 'failed', reason = 'over-limit', ended_at = 2, cursor = '1010000000000000056' where id = 2",
  );

  target.database.exec(
    "insert into x_checks (id, trigger, run, state, job_name, started_at, touched_at) values (1, 'schedule', 'original', 'claimed', 'threadsift-original', 1, 1)",
  );
  target.database.exec(
    "update x_checks set state = 'done', ended_at = 2, ids = 3, looked = 3 where id = 1",
  );
  const id = await gaveUpInFiles(t, target, zip);
  unblockItemFiles(target);
  assert.equal((await target.send("DELETE", `/api/restore/${String(id)}`)).status, 202);
  const result = await settledRestore(target, ["cancelled", "cancel-failed"]);

  assert.equal(result.state, "cancelled");
  assert.equal(target.database.rowCount("x_checks", "id = 1"), 0);
  assert.equal(target.database.rowCount("x_checks", "id = 2"), 0);
});

it("clears the Check now cursor when an empty Restore finishes", async (t) => {
  const source = await Instance.start();
  t.after(() => source.close());
  await source.setUp();
  const zip = await exportedZip(source);
  const target = await Instance.start();
  t.after(() => target.close());
  await target.setUp();
  startedRun(target);
  target.database.exec("update x_checks set cursor = '1010000000000000056' where id = 2");

  await startedRestore(target, zip);
  await restoredDone(target);
  assert.equal(target.database.rowCount("x_checks", "id = 2"), 0);
});
