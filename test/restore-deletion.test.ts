import assert from "node:assert/strict";
import { it } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { paste, until } from "./library-fixtures.ts";
import { startedRestore, restoredDone } from "./restore-fixtures.ts";
import { fresh, restoredVersion, savedText, savedX, text } from "./restore-generation-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";

it("immediately removes every restored copy of a withdrawn X file, including an unpublished retry", async (t) => {
  const { zip, status, key } = await savedX(await fresh(t));
  const target = await fresh(t);
  await restoredVersion(target, zip);
  const { files } = target.core;
  const [stored] = await listedKeys(files, "objects/");
  assert.ok(stored !== undefined);
  const retry = "f".repeat(32);
  target.database.exec(
    "insert into item_file_objects (id,restore_id,key,absent) select ?,restore_id,key,0 from item_file_objects where key=? and published=1",
    retry,
    key,
  );
  await files.put(stored.slice(0, -32) + retry, new Uint8Array([5]));
  await files.put(key, new Uint8Array([6]));
  assert.equal((await listedKeys(files, "objects/")).length, 2);
  await appliedUnderLease(target, [{ id: status, action: "delete" }], Date.now());
  assert.deepEqual(await listedKeys(files, "objects/"), []);
  assert.equal(await files.get(key), null);
});

it("replaces a restored post and its picture and removes both objects before the next sweep", async (t) => {
  const source = await fresh(t);
  const { id } = await savedText(source);
  await storeImages(source, imagesOf(id, 85, 1, 16));
  const target = await fresh(t);
  await restoredVersion(target, await exportedZip(source));
  const keys = () => listedKeys(target.core.files, "objects/");
  assert.equal((await keys()).length, 2);
  await paste(target, "sole", { title: "Changed", noDigest: true, postText: "Replacement" });
  await until("both replaced files disappear without a sweep", keys, (left) => left.length === 0);
  assert.match((await target.detail(id)).postText ?? "", /^Replacement\n/u);
});

for (const rollback of [true, false]) {
  it(
    rollback
      ? "reads legacy bytes after a second Restore and retires the older publication"
      : "retires a published object when its Item disappears",
    async (t) => {
      const { id, zip, key } = await savedText(await fresh(t));
      const target = await fresh(t);
      await restoredVersion(target, zip);
      assert.equal((await target.send("DELETE", "/api/items/" + String(id))).status, 204);
      if (rollback) {
        target.database.exec("update restores set updated_at = 1 where state = 'done'");
        await startedRestore(target, zip);
        await restoredDone(target);
        assert.ok((await listedKeys(target.core.files, "items/")).includes(key));
      }
      await cleanFiles(target.core);
      assert.deepEqual(await listedKeys(target.core.files, "objects/"), []);
      assert.equal(target.database.rowCount("item_file_objects"), 0);
      if (rollback) assert.equal((await target.detail(id)).postText, text);
    },
  );
}

it("retires mappings left by a cancelled older build even when a new Item names the same legacy key", async (t) => {
  const target = await fresh(t);
  const { id, key, zip } = await savedText(await fresh(t));
  await restoredVersion(target, zip);
  target.database.exec("update restores set state='cancelled',phase='undoing' where state='done'");
  await target.core.files.put(key, new TextEncoder().encode("New bytes"));
  await cleanFiles(target.core);
  assert.equal((await target.detail(id)).postText, "New bytes");
  assert.equal(target.database.rowCount("item_file_objects"), 0);
  assert.deepEqual(await listedKeys(target.core.files, "objects/"), []);
});

it("defers mapping retirement when a Restore takes the library during storage deletion", async (t) => {
  const { zip, id } = await savedText(await fresh(t));
  const target = await fresh(t);
  await restoredVersion(target, zip);
  assert.equal((await target.send("DELETE", "/api/items/" + String(id))).status, 204);
  const { files } = target.core;
  await files.delete(await listedKeys(files, "objects/"));
  const remove = files.delete.bind(files);
  const deleting = t.mock.method(files, "delete", async (keys: ReadonlyArray<string>) => {
    deleting.mock.restore();
    target.database.exec(
      "insert into restores (state,phase,bytes,parts,part_bytes,created_at,updated_at) values ('running','check',1,1,1,1,1)",
    );
    await remove(keys);
  });
  await cleanFiles(target.core);
  assert.equal(deleting.mock.callCount(), 1);
  assert.equal(target.database.rowCount("item_file_objects"), 1);
  target.database.exec("update restores set state='cancelled',finished_at=1 where state='running'");
  await cleanFiles(target.core);
  assert.equal(target.database.rowCount("item_file_objects"), 0);
});
