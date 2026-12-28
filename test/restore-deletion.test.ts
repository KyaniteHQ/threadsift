import assert from "node:assert/strict";

import { it } from "vitest";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { fresh, restoredVersion, savedX } from "./restore-generation-fixtures.ts";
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
    "insert into item_file_objects (id,restore_id,key,absent,published) select ?,restore_id,key,0,0 from item_file_objects where key=? and published=1",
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
