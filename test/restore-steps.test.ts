import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { RESTORE_JOB_MS } from "../src/core/contract/restore-contract.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  restoreStatus,
  settledAfterRetries,
  settledRestore,
  startedRestore,
} from "./restore-fixtures.ts";
import { entriesOf, manifestOf } from "./zip-fixtures.ts";

const PhaseSchema = z.object({ phase: z.string() });

const SAVED_TABLES = "files";

type Between = (target: Instance) => Promise<void> | void;

async function restoringWith(t: TestContext, zip: Uint8Array, between: Between) {
  const started: Array<Instance> = [];
  let met = false;

  const watched = (db: Database): Database => {
    const batch = db.batch.bind(db);

    db.batch = async (statements) => {
      const answer = await batch(statements);

      const [target] = started;

      if (met || target === undefined) return answer;

      const [run] = target.database.rows(PhaseSchema, "select phase from restores");

      if (run?.phase === SAVED_TABLES) {
        met = true;
        await between(target);
      }

      return answer;
    };

    return db;
  };

  const target = await Instance.start({ wrapDatabase: watched });
  t.onTestFinished(() => target.close());
  await target.setUp();
  started.push(target);

  assert.equal(await startedRestore(target, zip), 1);

  return { target, met: () => met };
}

describe("a Restore stopped between two of its steps", () => {
  let source: Instance;
  let zip: Uint8Array;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 3, linkOnly: 0, fileText: 1 });
    zip = await exportedZip(source);
  });

  afterAll(() => source.close());

  it("goes on after the saved step, and counts each row once, when the answer to a save is lost", async (t) => {
    const { target, met } = await restoringWith(t, zip, () => {
      throw new Error("The answer of the database was lost");
    });
    const done = await settledAfterRetries(target, "done");
    const { tables } = manifestOf(await entriesOf(zip));

    assert.ok(met());
    assert.deepEqual(
      done.restored,
      Object.fromEntries(
        Object.entries(tables).flatMap(([table, { rows }]) => (rows > 0 ? [[table, rows]] : [])),
      ),
    );
    assert.equal(target.database.rowCount("item_file_objects", "published = 1 and absent = 0"), 1);
    assert.equal(target.database.rowCount("items"), 4);
  });

  it("is undone when the owner cancels, without its uploaded parts and after an update", async (t) => {
    const { target, met } = await restoringWith(t, zip, async (instance) => {
      assert.equal(instance.database.rowCount("items"), 4);
      assert.equal((await instance.send("DELETE", "/api/restore/1")).status, 202);
      await instance.core.files.delete(await listedKeys(instance.core.files, "restores/"));
      instance.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");
    });

    await settledRestore(target, ["cancelled"]);
    assert.ok(met());
    assert.equal(target.database.rowCount("items"), 0);
    assert.equal(target.database.rowCount("item_file_objects"), 0);
  });

  it("fails as an Export of another release when an update runs in between", async (t) => {
    const { target } = await restoringWith(t, zip, (instance) => {
      instance.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");
    });

    const failed = await settledRestore(target, ["failed"]);

    assert.equal(failed.failure, "other-release");
    assert.equal((await restoreStatus(target)).state, "failed");
  });

  it("does its steps in one job, and in a second one when the time of the first is over", async (t) => {
    const now = performance.now.bind(performance);
    let passed = 0;

    vi.spyOn(performance, "now").mockImplementation(() => now() + passed);

    const { target, met } = await restoringWith(t, zip, () => {
      passed = RESTORE_JOB_MS;
    });

    await settledRestore(target, ["done"]);
    assert.ok(met());
    assert.equal(target.database.rowCount("jobs", "kind = 'restore'"), 2);
    assert.equal(target.database.rowCount("items"), 4);
  });
});
