import assert from "node:assert/strict";
import { it } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";

import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY, filedXItem } from "./x-withdraw-fixtures.ts";

(
  ["before", "after", "without token", "after without token", "lease held", "during lease"] as const
).forEach((when) => {
  it(`discards stale Check now inputs when Restore replaces the library (${when})`, async (t) => {
    const source = await Instance.start();
    t.after(() => source.close());
    await source.setUp();
    await filedXItem(source, insertedXItem(source, "1010000000000000055"));
    const zip = await exportedZip(source);
    const target = await Instance.start({ secretKey: SECRET_KEY });
    t.after(() => target.close());
    await target.setUp();
    if (!when.includes("without token")) {
      const saved = await target.send("PUT", "/api/settings/x-api", { token: "synthetic" });
      assert.equal(saved.status, 200);
    }

    target.database.exec(
      "insert into x_checks (id, trigger, run, state, reason, started_at, touched_at, ended_at, cursor) values (2, 'manual', 'previous', 'failed', 'over-limit', 1, 1, 2, '1010000000000000056')",
    );
    if (when === "lease held") {
      target.database.exec(
        "insert into scheduled_runs (task, last_run_at) values ('x-check-lease:busy', ?)",
        Date.now(),
      );
    }
    const { db } = target.core;
    const batch = db.batch.bind(db);
    let restored = false;
    const replace = async () => {
      restored = true;
      await startedRestore(target, zip);
      await restoredDone(target);
    };

    t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
      const table = when === "during lease" ? "scheduled_runs" : "x_checks";
      if (
        restored ||
        !args[0].some(
          (query) =>
            is(query, SQLiteInsertBase) && query.toSQL().sql.startsWith(`insert into "${table}"`),
        )
      ) {
        return batch(...args);
      }

      const before = when === "before" || when === "without token";
      if (before) await replace();
      const result = await batch(...args);
      if (!before) await replace();
      return result;
    });

    const answer = await target.send("POST", "/api/settings/x-api/check");
    assert.equal(answer.status, 412);
    assert.ok(restored);
    assert.equal(target.database.rowCount("x_checks", "id = 2"), 0);
  });
});

it("reports a refused Check now even if the Restore hold clears before the response", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const wrapper = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (
      !args[0].some(
        (query) =>
          is(query, SQLiteInsertBase) && query.toSQL().sql.startsWith('insert into "x_checks"'),
      )
    ) {
      return batch(...args);
    }
    instance.database.exec(HOLD_LIBRARY);
    try {
      return await batch(...args);
    } finally {
      instance.database.exec(RELEASE_LIBRARY);
    }
  });
  const start = () => instance.send("POST", "/api/settings/x-api/check");
  assert.equal((await start()).status, 503);
  assert.equal(instance.database.rowCount("x_checks", "id = 2"), 0);
  wrapper.mock.restore();
  assert.equal((await start()).status, 200);
  assert.equal(instance.database.rowCount("x_checks", "id = 2 and state = 'failed'"), 1);
});

it("keeps newer over-limit progress when a delayed Check now tries to claim it", async (t) => {
  const instance = await Instance.start();
  t.after(() => instance.close());
  await instance.setUp();
  instance.database.exec(
    "insert into x_checks (id, trigger, run, state, reason, started_at, touched_at, ended_at, cursor) values (2, 'manual', 'previous', 'failed', 'over-limit', 1, 1, 2, '1010000000000000051')",
  );
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  t.mock.method(db, "batch", (...args: Parameters<typeof batch>) => {
    if (
      args[0].some(
        (query) =>
          is(query, SQLiteInsertBase) && query.toSQL().sql.startsWith('insert into "x_checks"'),
      )
    ) {
      instance.database.exec(
        "update x_checks set run = 'newer', cursor = '1010000000000000052' where id = 2",
      );
    }
    return batch(...args);
  });
  assert.equal((await instance.send("POST", "/api/settings/x-api/check")).status, 200);
  assert.equal(
    instance.database.rowCount(
      "x_checks",
      "run = 'newer' and cursor = '1010000000000000052' and reason = 'over-limit'",
    ),
    1,
  );
});

(["not-configured", "secret-missing"] as const).forEach((reason) => {
  it(`stores a terminal Check now claim for ${reason} without exposing a running row`, async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });
    t.after(() => instance.close());
    await instance.setUp();
    if (reason === "secret-missing") {
      const other = await sealedSecrets("ab".repeat(32));
      assert.ok(other);
      instance.database.exec(
        "insert into x_api_settings (id, sealed_token) values (1, ?)",
        await other.seal("synthetic", SEALED_AS.xApiToken),
      );
    }
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    let atClaim = 0;
    t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
      const rows = await batch(...args);
      if (
        args[0].some(
          (query) =>
            is(query, SQLiteInsertBase) && query.toSQL().sql.startsWith('insert into "x_checks"'),
        )
      ) {
        atClaim = instance.database.rowCount(
          "x_checks",
          "id = 2 and state = 'failed' and ended_at = started_at and reason = ?",
          reason,
        );
      }
      return rows;
    });
    assert.equal((await instance.send("POST", "/api/settings/x-api/check")).status, 200);
    assert.equal(atClaim, 1);
  });
});
