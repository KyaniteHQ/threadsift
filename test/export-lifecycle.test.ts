import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, describe, it } from "vitest";

import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import {
  downloadedManifest,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { bytesOfKey, imagesOf, postTextKey, storeImages } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { loggedAttempts, untilRetried } from "./job-fixtures.ts";
import { whileHeld } from "./restore-fixtures.ts";
import { refusal } from "./restoring-fixtures.ts";

describe("one Export exists at a time and a stopped slice is retried, then given up", () => {
  let instance: Instance;
  let library: SavedLibrary;
  let text: Uint8Array;

  const key = () => postTextKey(firstLongText(library).id);

  const status = () => instance.read("GET", "/api/export", ExportStatusSchema);

  const remove = (id: number) => instance.send("DELETE", `/api/export?id=${String(id)}`);

  const removeShown = async () => {
    const shown = await status();

    if (shown.state !== "none") assert.equal((await remove(shown.id)).status, 204);
  };

  const startedWithoutText = async () => {
    await removeShown();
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
    assert.equal((await startedWithoutText()).status, 202);

    const end = await failed();

    assert.ok(end.state === "failed", `the Export failed, not ${end.state}`);

    return end;
  };

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    library = await savedLibrary(instance, { inlineText: 1, linkOnly: 39, fileText: 1 });
    text = await bytesOfKey(instance, key());
  });

  afterEach(async () => {
    await instance.core.files.put(key(), text);
  });

  afterAll(() => instance.close());

  it("answers 503 restoring to a start while a Restore holds the library and does not replace the ready Export", async () => {
    const ready = await readyExport(instance);
    const [answer, held] = await whileHeld(
      instance,
      async () => [await instance.send("POST", "/api/export"), await status()] as const,
    );

    assert.equal(answer.status, 503);
    assert.deepEqual([refusal(answer).body.code, held], ["restoring", ready.status]);
  });

  it("stays when a delete names no Export, or an older one that another tab still shows", async () => {
    const older = await readyExport(instance);
    const newer = await readyExport(instance);

    assert.equal((await instance.send("DELETE", "/api/export")).status, 400);
    assert.equal((await remove(older.id)).status, 404);
    assert.deepEqual(await status(), newer.status);
    assert.equal((await remove(newer.id)).status, 204);
    assert.equal((await status()).state, "none");
  });

  it("is downloaded only while it is ready", async () => {
    const { id } = await readyExport(instance);
    const downloaded = async () =>
      (await instance.request(`/api/export/${String(id)}/download`, { method: "HEAD" })).status;
    const inState = (state: string) => {
      instance.database.exec("update exports set state = ? where id = ?", state, id);

      return downloaded();
    };

    assert.deepEqual(
      [await downloaded(), await inState("running"), await inState("failed")],
      [200, 404, 404],
    );
  });

  it("fails with gave-up after two rounds of 3 attempts at a slice that cannot read a file", async () => {
    const attempts = loggedAttempts("export");

    assert.equal((await failedExport()).failure, "gave-up");
    assert.deepEqual(attempts(), [1, 2, 3, 1, 2, 3]);
  });

  it("fails and gives no zip when its saved position is no part of an Export", async () => {
    await removeShown();
    instance.database.exec(
      "create trigger misplaced after insert on exports begin update exports set stream = 'nowhere' where id = new.id; end",
    );

    assert.equal((await instance.send("POST", "/api/export")).status, 202);

    const end = await failed();

    instance.database.exec("drop trigger misplaced");
    assert.ok(end.state === "failed", `the Export failed, not ${end.state}`);
    assert.equal(end.failure, "gave-up");
    assert.equal(
      (await instance.request(`/api/export/${String(end.id)}/download`, { method: "HEAD" })).status,
      404,
    );
  });

  it("fails rather than finish without a stored image it cannot read", async () => {
    const staged = imagesOf(firstLongText(library).id, 912, 1, 1024);

    await storeImages(instance, staged);
    await instance.core.files.delete(staged.images.map((image) => image.key));
    await removeShown();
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
  });
});
