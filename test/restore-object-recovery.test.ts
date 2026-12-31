import assert from "node:assert/strict";

import { it, vi } from "vitest";
import type { TestContext } from "vitest";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import {
  restoredDone,
  settledAfterRetries,
  settledRestore,
  startedRestore,
  uploadedRestore,
} from "./restore-fixtures.ts";
import { fresh, savedText, text } from "./restore-generation-fixtures.ts";

function losingAcknowledgements(
  files: Awaited<ReturnType<typeof fresh>>["core"]["files"],
  loses: (key: string) => boolean,
) {
  const put = files.put.bind(files);

  return vi.spyOn(files, "put").mockImplementation(async (...args: Parameters<typeof put>) => {
    await put(...args);

    if (args[0].startsWith("objects/") && loses(args[0])) {
      throw new Error("Write acknowledgement lost");
    }
  });
}

async function paused(t: TestContext) {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  const id = await uploadedRestore(target, zip);
  const path = "/api/restore/" + String(id);
  const { files } = target.core;
  const names = new Set<string>();
  const fail = losingAcknowledgements(files, (key) => {
    names.add(key);

    return true;
  });
  assert.equal((await target.send("POST", path + "/start")).status, 202);
  const status = await settledAfterRetries(target, "paused");
  fail.mockRestore();
  assert.equal(status.resumable, true);
  assert.equal(names.size, 6);
  return { target, path, item, names, files };
}

it("resumes with fresh files after six lost acknowledgements and collects only failed attempts", async (t) => {
  const { target, path, item, names, files } = await paused(t);
  assert.equal((await target.send("POST", path + "/resume")).status, 202);
  const done = await restoredDone(target);
  assert.equal(done.missingFiles, 0);
  await cleanFiles(target.core);
  const keys = await listedKeys(files, "objects/");
  assert.equal(keys.length, 1);
  assert.ok(keys.every((key) => !names.has(key)));
  assert.equal((await target.detail(item)).postText, text);
});

it("tries again by itself 10 minutes after three lost acknowledgements, before it asks", async (t) => {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  let lost = 0;

  losingAcknowledgements(target.core.files, () => {
    if (lost === 3) return false;

    lost += 1;

    return true;
  });
  await startedRestore(target, zip);
  await settledAfterRetries(target, "done");
  assert.equal(lost, 3);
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

it("refuses a migration change before resuming versioned files", async (t) => {
  const { target, path, files, names } = await paused(t);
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

async function restoredWithOnePutDisturbed(t: TestContext, disturbance: string) {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  const { files } = target.core;
  const put = files.put.bind(files);
  const names: Array<string> = [];

  vi.spyOn(files, "put").mockImplementation(async (...args: Parameters<typeof put>) => {
    await put(...args);

    if (!args[0].startsWith("objects/")) return;

    names.push(args[0]);

    if (names.length === 1) target.database.exec(disturbance);
  });

  await startedRestore(target, zip);
  await settledAfterRetries(target, "done");

  return { target, item, names, files };
}

it("publishes nothing when a reservation changed after its file was written, and writes the file again", async (t) => {
  const { target, item, names } = await restoredWithOnePutDisturbed(
    t,
    "update item_file_objects set absent = 1 where published = 0",
  );

  assert.equal(names.length, 2);
  assert.equal(target.database.rowCount("item_file_objects", "published = 1 and absent = 0"), 1);
  assert.equal(target.database.rowCount("item_file_objects", "published = 1 and absent = 1"), 0);
  assert.equal((await target.detail(item)).postText, text);
});

it("deletes the file of an attempt that lost its claim, and publishes that of the next one", async (t) => {
  const { target, item, names, files } = await restoredWithOnePutDisturbed(
    t,
    "update jobs set state = 'queued', claim_expires = null, attempts = attempts + 1 where kind = 'restore' and state = 'running'",
  );

  assert.equal(names.length, 2);
  assert.deepEqual(await listedKeys(files, "objects/"), names.slice(1));
  assert.equal((await target.detail(item)).postText, text);
});
