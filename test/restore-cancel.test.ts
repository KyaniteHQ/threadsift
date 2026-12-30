import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoreStatus, uploadedRestore } from "./restore-fixtures.ts";

describe("the owner cancels, resumes and undoes a Restore", () => {
  let source: Instance;
  let zip: Uint8Array;
  let target: Instance;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();

    firstLongText(await savedLibrary(source, { inlineText: 1, fileText: 1 }));
    zip = await exportedZip(source);
  });

  afterAll(() => source.close());

  beforeEach(async () => {
    target = await Instance.start();
    await target.setUp();
  });

  afterEach(() => target.close());

  const send = (method: string, id: number, action = "") =>
    target.send(method, `/api/restore/${String(id)}${action}`);

  it("cancels an upload at once, deletes its parts, and cancels again with 204", async () => {
    const id = await uploadedRestore(target, zip);

    const keys = await listedKeys(target.core.files, `restores/${String(id)}/`);
    assert.equal(keys.length, 1);
    assert.match(keys[0] ?? "", /\/part-1-[a-f0-9]{32}$/u);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await restoreStatus(target)).state, "cancelled");
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), []);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await target.send("POST", "/api/restore", { bytes: 1, parts: 1 })).status, 201);
  });
});
