import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { entering } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import {
  archiveOff,
  restoredDone,
  settledAfterRetries,
  settledRestore,
} from "./restore-fixtures.ts";
import { fresh, savedText, text, versionedUpload } from "./restore-generation-fixtures.ts";

async function paused(t: TestContext) {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  await archiveOff(target);
  const id = await versionedUpload(target, zip);
  const path = "/api/restore/" + String(id);
  const { files } = target.core;
  const put = files.put.bind(files);
  const names = new Set<string>();
  const fail = t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    await put(...args);
    if (args[0].startsWith("objects/")) {
      names.add(args[0]);
      throw new Error("Write acknowledgement lost");
    }
  });
  assert.equal((await target.send("POST", path + "/start")).status, 202);
  const status = await settledAfterRetries(target, "paused");
  fail.mock.restore();
  assert.equal(status.resumable, true);
  assert.equal(names.size, 3);
  return { target, path, item, names, files, id };
}

it("resumes with fresh files after three lost acknowledgements and collects only failed attempts", async (t) => {
  const { target, path, item, names, files } = await paused(t);
  assert.equal((await target.send("POST", path + "/resume")).status, 202);
  const done = await restoredDone(target);
  assert.equal(done.files, 1);
  assert.equal(done.missingFiles, 0);
  await cleanFiles(target.core);
  const keys = await listedKeys(files, "objects/");
  assert.equal(keys.length, 1);
  assert.ok(keys.every((key) => !names.has(key)));
  assert.equal((await target.detail(item)).postText, text);
});

it("undo retires every reservation and a late write cannot reappear in the library", async (t) => {
  const { target, path, names, files } = await paused(t);
  const [late] = names;
  assert.ok(late !== undefined);
  assert.equal((await target.send("DELETE", path)).status, 202);
  await settledRestore(target, ["cancelled"]);
  assert.equal(target.database.rowCount("items"), 0);
  assert.equal(target.database.rowCount("item_file_objects"), 0);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
  await files.put(late, new Uint8Array([1]));
  const replacement = await savedText(target);
  assert.equal((await target.detail(replacement.id)).postText, text);
  await cleanFiles(target.core);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
});

for (const phase of ["files"] as const) {
  it("refuses a migration change before resuming versioned " + phase, async (t) => {
    const { target, path, files, names, id } = await paused(t);
    if (phase !== "files") {
      const moved = entering(phase, true);
      target.database.exec(
        "update restores set phase=?,cursor=? where id=?",
        moved.phase,
        moved.cursor,
        id,
      );
    }
    target.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");
    assert.equal((await target.send("POST", path + "/resume")).status, 202);
    const failed = await settledRestore(target, ["failed"]);
    assert.equal(failed.failure, "other-release");
    assert.equal(failed.holdsLibrary, true);
    assert.deepEqual(new Set(await listedKeys(files, "objects/")), names);
    assert.equal((await target.send("DELETE", path)).status, 202);
    await settledRestore(target, ["cancelled"]);
    assert.deepEqual(await listedKeys(files, "objects/"), []);
  });
}
