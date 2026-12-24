import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import { ExportStatusSchema, StartedExportSchema } from "../src/core/contract/export-contract.ts";
import { DAY_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import {
  downloadedManifest,
  downloadedZip,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import {
  bytesOfKey,
  exportKeys,
  imagesOf,
  postTextKey,
  storeImages,
  strayExportObject,
} from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { loggedAttempts, untilRetried } from "./job-fixtures.ts";
import { refusal, settledRestore, startedRestore, whileHeld } from "./restore-fixtures.ts";
import { nextSweep, sweptWith } from "./weekly-claim-fixtures.ts";

async function restoredInto(zip: Uint8Array) {
  const into = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await into.setUp();
    await startedRestore(into, zip);

    return await settledRestore(into, ["done", "failed"]);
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

  it("leaves out a file that no row names any more when a change pass reads it, and retries no slice", async (t) => {
    const attempts = loggedAttempts(t, "export");
    const late = imagesOf(firstLongText(library).id, 911, 1, 1024);
    const files = instance.core.files;
    const get = files.get.bind(files);
    const asked: Array<string> = [];

    t.mock.method(files, "get", async (name: string) => {
      if (name === key() && asked.length === 0) await storeImages(instance, late);

      if (late.images.some((image) => image.key === name)) {
        instance.database.exec("delete from media where file_key = ?", name);
        await files.delete([name]);
      }

      asked.push(name);

      return get(name);
    });
    await instance.send("DELETE", "/api/export");
    await readyExport(instance, 2 * MINUTE_MS);

    assert.deepEqual(
      [asked.filter((name) => name !== key()), attempts()],
      [late.images.map((image) => image.key), []],
    );
  });

  it("fails rather than finish without a stored image it cannot read", async () => {
    const staged = imagesOf(firstLongText(library).id, 912, 1, 1024);

    await storeImages(instance, staged);
    await instance.core.files.delete(staged.images.map((image) => image.key));
    await instance.send("DELETE", "/api/export");
    assert.equal((await instance.send("POST", "/api/export")).status, 202);

    const end = await untilRetried(
      instance,
      "export",
      "the Export has ended",
      status,
      ({ state }) => state !== "running",
    );

    instance.database.exec("delete from media");
    assert.equal(end.state, "failed");
  });

  it("starts a new Export that completes after a failed one", async () => {
    const { id } = await failedExport();

    await instance.core.files.put(key(), text);

    const again = await readyExport(instance);
    const manifest = await downloadedManifest(instance, again.id);

    assert.notEqual(again.id, id);
    assert.equal(manifest.tables["items"]?.rows, library.ids.length);
    assert.equal((await restoredInto(await downloadedZip(instance, again.id))).state, "done");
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

    await whileHeld(instance, () => sweptAfter("finished_at", ready.id, DAY_MS + 1), "paused");

    assert.deepEqual(await status(), { state: "none" });
    assert.deepEqual(await exportKeys(instance, ready.id), []);
  });
});
