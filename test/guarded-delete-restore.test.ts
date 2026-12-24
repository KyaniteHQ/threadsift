import assert from "node:assert/strict";
import { it } from "node:test";

import { restoreRuns } from "../src/core/kernel/schema.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { deleteAnswer, isStored } from "./guarded-delete-fixtures.ts";
import { Instance } from "./instance.ts";
import { TARGETS, marked, storedItem, storedReading } from "./reading-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

for (const target of TARGETS) {
  it(`${target.name} deletes a restored Item between two units of the Restore that brought it back, and the Restore still finishes`, async (t) => {
    const source = await Instance.start();

    t.after(() => source.close());
    await source.setUp();

    const [removed, kept] = [await storedItem(source.core.db), await storedItem(source.core.db)];
    const zip = await exportedZip(source);
    const { instance, refresh } = await target(t);
    const { db } = instance.core;
    const earlier = instance.database.libraryName();
    const batch = db.batch.bind(db);
    let answers: ReadonlyArray<string | number> | undefined;

    t.mock.method(db, "batch", async (queries: Parameters<typeof batch>[0]) => {
      const results = await batch(queries);
      const [run] = await db
        .select({ state: restoreRuns.state, phase: restoreRuns.phase })
        .from(restoreRuns);

      if (answers === undefined && run?.state === "running" && run.phase.endsWith("search")) {
        answers = [];
        await refresh();

        const { revision: itemRevision } = await storedReading(db, removed);

        answers = [
          (await marked(instance, removed, { read: true, itemRevision })).status,
          await deleteAnswer(instance, removed, { itemRevision }),
          await deleteAnswer(instance, removed, { itemRevision }),
          await deleteAnswer(instance, kept, { itemRevision, library: `${earlier} earlier` }),
        ];
      }

      return results;
    });

    await startedRestore(instance, zip);
    await restoredDone(instance);
    assert.deepEqual(answers, [503, "deleted", "gone", "library-changed"]);
    assert.deepEqual([await isStored(db, removed), await isStored(db, kept)], [false, true]);
  });
}
