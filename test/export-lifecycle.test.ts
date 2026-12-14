import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import {
  EXPORT_SLICE_BYTES,
  ExportStatusSchema,
  StartedExportSchema,
} from "../src/core/contract/export-contract.ts";
import { DAY_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import {
  assertWithinCap,
  downloadedManifest,
  downloadedZip,
  firstLongText,
  readyExport,
  savedLibrary,
  sliceEntries,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import {
  assertOneTryPerRead,
  assertTaskChunkBudget,
  loggedAttempts,
  restartedOnFirstRun,
  untilRetried,
} from "./export-run-fixtures.ts";
import {
  bytesOfKey,
  clonedItems,
  deletedOnSecondRead,
  exportKeys,
  fetchedAnHourAhead,
  grownOnFirstTaskRead,
  grownToSplitTaskPages,
  paddedCloneTasks,
  postTextKey,
  removedClones,
  savedFileItem,
  strayExportObject,
} from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { refusal, settledRestore, startedRestore, whileHeld } from "./restore-fixtures.ts";
import { nextSweep, sweptWith } from "./weekly-claim-fixtures.ts";

const CLONES = 2047;

const RESTORE_DEADLINE_MS = 600_000;

const CLONED_EXPORT_DEADLINE_MS = 180_000;

const TASK_PAGE = /\/again\/(tasks\.\d+\.json)$/u;

async function restoredInto(zip: Uint8Array) {
  const into = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await into.setUp();
    await startedRestore(into, zip);

    return await settledRestore(into, ["done", "failed"], RESTORE_DEADLINE_MS);
  } finally {
    await into.close();
  }
}

describe("one Export exists at a time and a stopped slice is retried, then given up", () => {
  let instance: Instance;
  let library: SavedLibrary;
  let text: Uint8Array;

  const key = () => postTextKey(firstLongText(library).id);

  const status = () => instance.read("GET", "/api/export", ExportStatusSchema);

  const sweptAfter = (column: "updated_at" | "finished_at", id: number, ageMs: number) =>
    sweptWith(instance, (now) => {
      instance.database.exec(`update exports set ${column} = ? where id = ?`, now - ageMs, id);
    });

  const startedWithoutText = async () => {
    await instance.send("DELETE", "/api/export");
    await instance.core.files.delete([key()]);

    return instance.send("POST", "/api/export");
  };

  const failed = () =>
    untilRetried(
      instance,
      "export",
      "the Export has failed",
      status,
      ({ state }) => state === "failed",
    );

  const failedExport = async () => {
    const started = StartedExportSchema.parse(JSON.parse((await startedWithoutText()).body));

    return { id: started.id, status: await failed() };
  };

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    library = await savedLibrary(instance, { inlineText: 1, linkOnly: 39, fileText: 1 });
    text = await bytesOfKey(instance, key());
  });

  afterEach(async () => {
    await instance.core.files.put(key(), text);
  });

  after(() => instance.close());

  it("answers 409 to a second start while an Export runs", async () => {
    const started = await startedWithoutText();

    assert.equal(started.status, 202);
    assert.equal((await status()).state, "running");
    assert.equal((await instance.send("POST", "/api/export")).status, 409);

    await failed();
  });

  it("answers 503 restoring to a start while a Restore holds the library and does not replace the ready Export", async () => {
    const ready = await readyExport(instance);
    const [answer, held] = await whileHeld(
      instance,
      async () => [await instance.send("POST", "/api/export"), await status()] as const,
    );

    assert.equal(answer.status, 503);
    assert.deepEqual([refusal(answer).body.code, held], ["restoring", ready.status]);
  });

  it("answers 503 restoring, not 409, to a start while an Export runs and a Restore holds the library", async () => {
    assert.equal((await startedWithoutText()).status, 202);
    assert.equal((await status()).state, "running");
    const answer = await whileHeld(instance, () => instance.send("POST", "/api/export"));

    assert.equal(answer.status, 503);
    assert.equal(refusal(answer).body.code, "restoring");

    await failed();
  });

  it("fails with gave-up after 3 attempts at a slice that cannot read a file", async (t) => {
    const attempts = loggedAttempts(t, "export");
    const { status: end } = await failedExport();

    assert.ok(end.state === "failed", `the Export failed, not ${end.state}`);
    assert.equal(end.failure, "gave-up");
    assert.deepEqual(attempts(), [1, 2, 3]);
  });

  it("starts a new Export that completes after a failed one", async (t) => {
    const { id } = await failedExport();

    await instance.core.files.put(key(), text);

    const padded = await clonedItems(instance, library.highlightedId, CLONES);
    const extra = await savedFileItem(instance);
    let restoreFetched = fetchedAnHourAhead(instance);
    const reads = deletedOnSecondRead(t, instance, extra);

    try {
      const again = await readyExport(instance, CLONED_EXPORT_DEADLINE_MS);
      const manifest = await downloadedManifest(instance, again.id);
      const slices = await sliceEntries(
        instance,
        again.id,
        await downloadedZip(instance, again.id),
      );

      assert.notEqual(again.id, id);
      assert.equal(reads(), 2);
      assert.equal(manifest.tables["items"]?.rows, library.ids.length + CLONES + 1);
      assert.equal(manifest.replaced?.items, library.ids.length + CLONES);
      assert.ok((manifest.replaced?.index.at(-1)?.last ?? extra) < extra);
      slices.forEach((slice, at) => {
        assertWithinCap(slice, EXPORT_SLICE_BYTES, `slice ${String(at + 1)}`);
      });

      const grown = grownToSplitTaskPages(slices, padded, EXPORT_SLICE_BYTES);

      t.mock.restoreAll();
      restoreFetched();

      const later = await savedFileItem(instance);

      restoreFetched = fetchedAnHourAhead(instance);
      paddedCloneTasks(instance, padded, CLONES);
      deletedOnSecondRead(t, instance, later, grownOnFirstTaskRead(instance, padded, grown));
      const runs = restartedOnFirstRun(t, instance);

      const split = await runs.ready(CLONED_EXPORT_DEADLINE_MS);
      const zip = await downloadedZip(instance, split.id);
      const pages = (await sliceEntries(instance, split.id, zip)).map((slice) =>
        slice.flatMap(({ name }) => TASK_PAGE.exec(name)?.[1] ?? []),
      );

      assert.deepEqual(pages.flat(), ["tasks.1.json", "tasks.2.json"]);
      assert.deepEqual(pages.slice(-2), [["tasks.1.json"], ["tasks.2.json"]]);
      await runs.assertCounted(zip);
      assert.equal((await restoredInto(zip)).state, "done");
      t.mock.restoreAll();
      await assertTaskChunkBudget(t, instance, padded);
    } finally {
      t.mock.restoreAll();
      restoreFetched();
      await removedClones(instance, padded, CLONES);
    }
  });

  it("deletes the objects of a failed Export 12 minutes after its last update, and not before", async () => {
    const { id } = await failedExport();

    assert.ok((await exportKeys(instance, id)).length > 0);

    await sweptAfter("updated_at", id, 12 * MINUTE_MS);
    assert.ok((await exportKeys(instance, id)).length > 0, "12 minutes old");

    await sweptAfter("updated_at", id, 12 * MINUTE_MS + 1);
    assert.deepEqual(await exportKeys(instance, id), []);
    assert.equal(instance.database.rowCount("exports", "id = ? and state = 'expired'", id), 1);
  });

  it("replaces a ready Export on a new start, deleting the old objects, and answers 404 to the old download and 200 to the new one", async () => {
    const first = await readyExport(instance);

    assert.ok((await exportKeys(instance, first.id)).length > 0);

    const second = await readyExport(instance);

    assert.notEqual(second.id, first.id);
    assert.deepEqual(await exportKeys(instance, first.id), []);
    assert.equal(
      (await instance.send("GET", `/api/export/${String(first.id)}/download`)).status,
      404,
    );
    assert.equal(
      (await instance.send("GET", `/api/export/${String(second.id)}/download`)).status,
      200,
    );
  });

  it("deletes a ready Export at once and answers 404 when none is left", async () => {
    const ready = await readyExport(instance);

    assert.equal((await instance.send("DELETE", "/api/export")).status, 204);
    assert.deepEqual(await status(), { state: "none" });
    assert.deepEqual(await exportKeys(instance, ready.id), []);
    assert.equal((await instance.send("DELETE", "/api/export")).status, 404);
  });

  it("removes at the next sweep an object a stalled slice wrote after the Export expired", async () => {
    const ready = await readyExport(instance);

    await instance.send("DELETE", "/api/export");
    await strayExportObject(instance, ready.id);
    await nextSweep(instance);
    assert.deepEqual(await exportKeys(instance, ready.id), []);
  });

  it("keeps a ready Export 24 hours after it finished and removes it at the next sweep after that", async () => {
    const ready = await readyExport(instance);

    await sweptAfter("finished_at", ready.id, DAY_MS);
    assert.equal((await status()).state, "ready");
    assert.ok((await exportKeys(instance, ready.id)).length > 0);

    await sweptAfter("finished_at", ready.id, DAY_MS + 1);
    assert.deepEqual(await status(), { state: "none" });
    assert.deepEqual(await exportKeys(instance, ready.id), []);
  });

  it("removes a ready Export at the first sweep past its 24 hours while a Restore that gave up holds the library", async () => {
    const ready = await readyExport(instance);

    await whileHeld(instance, () => sweptAfter("finished_at", ready.id, DAY_MS + 1), "gave-up");

    assert.deepEqual(await status(), { state: "none" });
    assert.deepEqual(await exportKeys(instance, ready.id), []);
  });
});

describe("an Item that changes after every slice publishes it", () => {
  it("uses one try for each read, also when it changes back, and fails with attempts before a ninth", async (t) => {
    await assertOneTryPerRead(t);
  });
});
