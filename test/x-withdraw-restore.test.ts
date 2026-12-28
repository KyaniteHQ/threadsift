import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteDeleteBase } from "drizzle-orm/sqlite-core";
import { it, vi } from "vitest";

import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { filedXItem } from "./x-withdraw-fixtures.ts";

it("refuses a planned root withdrawal after Restore reuses the Item id", async (t) => {
  const source = await Instance.start();
  t.onTestFinished(() => source.close());
  await source.setUp();
  const replacement = "1010000000000000044";
  const restored = await filedXItem(source, insertedXItem(source, replacement));
  const zip = await exportedZip(source);
  const target = await Instance.start();
  t.onTestFinished(() => target.close());
  await target.setUp();
  const original = "1010000000000000045";
  const id = insertedXItem(target, original);

  assert.equal(id, restored);
  const run = startedRun(target);
  target.database.exec("update x_checks set cursor = ? where id = 2", original);
  const { db } = target.core;
  const batch = db.batch.bind(db);
  let replaced = false;

  vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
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
    appliedUnderLease(target, [{ id: status, action: "delete" }], Date.now(), Date.now(), run);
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
