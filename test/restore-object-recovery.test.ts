import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { cleanRestoreParts } from "../src/features/restore/core/restore-parts.ts";
import { restoredDone, settledAfterRetries, settledRestore } from "./restore-fixtures.ts";
import { fresh, savedText, text, versionedUpload } from "./restore-generation-fixtures.ts";
import { holdClaim } from "./weekly-claim-fixtures.ts";

async function paused(t: TestContext) {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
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
  await restoredDone(target);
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
  assert.equal(target.database.rowCount("item_file_objects"), 0);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
  await files.put(late, new Uint8Array([1]));
  const replacement = await savedText(target);
  assert.equal((await target.detail(replacement.id)).postText, text);
  await cleanFiles(target.core);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
});

it("never resumes an expired selection when the sweep clock moves back before deletion", async (t) => {
  const { target, path, files, id } = await paused(t);
  const now = Date.now();
  target.database.exec("update restores set updated_at = ? where id = ?", now - DAY_MS - 1, id);
  holdClaim(target, "sweep", now);
  const remove = files.delete.bind(files);
  const deleting = t.mock.method(files, "delete", async (keys: ReadonlyArray<string>) => {
    deleting.mock.restore();
    holdClaim(target, "sweep", now - 2);
    assert.equal((await target.send("POST", path + "/resume")).status, 400);
    await remove(keys);
  });
  await cleanRestoreParts(target.core);
  assert.equal(deleting.mock.callCount(), 1);
  assert.deepEqual(await listedKeys(files, "restores/"), []);
});

it("retries the same window with fresh names when its publication loses a reservation", async (t) => {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  const id = await versionedUpload(target, zip);
  const { files } = target.core;
  const put = files.put.bind(files);
  const names = new Set<string>();
  t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    await put(...args);
    if (!args[0].startsWith("objects/")) return;
    names.add(args[0]);
    if (names.size === 1) target.database.exec("delete from item_file_objects where published = 0");
  });
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await settledAfterRetries(target, "done");
  assert.equal(names.size, 2);
  assert.equal(target.database.rowCount("item_file_objects"), 1);
  await cleanFiles(target.core);
  assert.equal((await target.detail(item)).postText, text);
  assert.equal((await listedKeys(files, "objects/")).length, 1);
});

it("advances past a full page of live mappings and retires a reservation with no bytes", async (t) => {
  const { zip, id: item } = await savedText(await fresh(t));
  const target = await fresh(t);
  const id = await versionedUpload(target, zip);
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await restoredDone(target);
  target.database.exec(
    "with recursive n(i) as (values(1) union all select i+1 from n where i<100) insert into media (item_id,kind,source_url,position,outcome,file_key,content_type,size) select ?, 'image','https://example.com/' || i,i,'stored','items/1/img-1-0-' || i || '.png','image/png',1 from n",
    item,
  );
  target.database.exec(
    "insert into item_file_objects (id,restore_id,key,published,absent) select printf('%032x',position), ?,file_key,1,1 from media",
    id,
  );
  target.database.exec(
    "insert into item_file_objects (id,restore_id,key,published,absent) values ('ffffffffffffffffffffffffffffffff',?,'items/1/post-9-1.md',0,0)",
    id,
  );
  await cleanFiles(target.core);
  assert.equal(target.database.rowCount("item_file_objects"), 102);
  await cleanFiles(target.core);
  assert.equal(target.database.rowCount("item_file_objects"), 101);
  assert.equal((await target.detail(item)).postText, text);
});
