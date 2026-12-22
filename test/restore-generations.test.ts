import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { putPart, restoredDone } from "./restore-fixtures.ts";
import {
  fresh,
  savedX,
  savedText,
  text,
  restoredVersion,
  versionedUpload,
} from "./restore-generation-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";

function beforeDeletion(
  t: TestContext,
  instance: Instance,
  key: string,
  action: () => Promise<void>,
) {
  const { files } = instance.core;
  const remove = files.delete.bind(files);
  const finished = Promise.withResolvers<void>();
  const delayed = t.mock.method(files, "delete", async (keys: ReadonlyArray<string>) => {
    if (keys.includes(key)) {
      delayed.mock.restore();
      try {
        await action();
        await remove(keys);
        finished.resolve();
      } catch (error) {
        finished.reject(error);
      }
    } else {
      await remove(keys);
    }
  });

  return finished.promise;
}

for (const mode of ["sweep", "replacement"] as const) {
  it(`keeps restored post text when the previous ${mode} deletes its file late`, async (t) => {
    const target = await fresh(t);
    const { id, key, zip } = await savedText(target);
    const remove = async () => {
      assert.equal((await target.send("DELETE", `/api/items/${String(id)}`)).status, 204);
    };

    if (mode === "sweep") await remove();

    const finished = beforeDeletion(t, target, key, async () => {
      if (mode === "replacement") await remove();
      await restoredVersion(target, zip);
      assert.equal((await target.detail(id)).postText, text);
    });

    if (mode === "sweep") {
      await cleanFiles(target.core);
    } else {
      await paste(target, "sole", {
        title: "Changed",
        noDigest: true,
        postText: "Replacement",
        unsettled: true,
      });
    }

    await finished;
    await cleanFiles(target.core);
    assert.equal((await target.detail(id)).postText, text);
    assert.equal(await target.core.files.get(key), null);
    assert.equal((await listedKeys(target.core.files, "objects/")).length, 1);
  });
}

it("keeps a restored X file when a withdrawal finishes after Restore", async (t) => {
  const target = await fresh(t);
  const { status, id, key, zip } = await savedX(target);
  const finished = beforeDeletion(t, target, key, async () => {
    assert.equal((await target.send("DELETE", `/api/items/${String(id)}`)).status, 204);
    await restoredVersion(target, zip);
  });

  await appliedUnderLease(target, [{ id: status, action: "delete" }], Date.now());
  await finished;
  assert.equal((await target.detail(id)).postText, key);
  assert.equal(await target.core.files.get(key), null);
});

it("refuses a part that started before Start and finishes after Start", async (t) => {
  const source = await fresh(t);
  const { id, zip } = await savedText(source);
  const target = await fresh(t);
  const run = await versionedUpload(target, zip);
  const { files } = target.core;
  const put = files.put.bind(files);
  const arrived = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const delayed = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    delayed.mock.restore();
    arrived.resolve();
    await resume.promise;
    await put(key, bytes);
  });
  const replacement = putPart(target, run, new Uint8Array(zip.length));
  await arrived.promise;
  try {
    assert.equal((await target.send("POST", `/api/restore/${String(run)}/start`)).status, 202);
  } finally {
    resume.resolve();
  }
  assert.equal((await replacement).status, 409);
  await restoredDone(target);
  assert.equal((await target.detail(id)).postText, text);
  assert.deepEqual(await listedKeys(files, "restores/"), []);
});
