import assert from "node:assert/strict";
import { it } from "node:test";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { restoredDone, uploadedRestore } from "./restore-fixtures.ts";
import { fresh, savedX } from "./restore-generation-fixtures.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

it("restores a file-backed Item on D1 and R2", async (t) => {
  const { target, refresh } = await workerRestore(t);
  const { zip, key, id: itemId } = await savedX(await fresh(t));
  const id = await uploadedRestore(target, zip);
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await restoredDone(target);
  await refresh();
  assert.equal((await target.detail(itemId)).postText, key);
  assert.equal((await listedKeys(target.core.files, "objects/")).length, 1);
});
