import assert from "node:assert/strict";
import { it } from "node:test";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import {
  putPart,
  refusal,
  restoredDone,
  restoreStatus,
  startedRestore,
  uploadedRestore,
} from "./restore-fixtures.ts";
import { fresh } from "./restore-generation-fixtures.ts";
import { legacyUpload } from "./restore-legacy.ts";

it("keeps a legacy upload for cancellation and accepts a fresh upload after an update", async (t) => {
  const target = await fresh(t);
  const zip = await exportedZip(await fresh(t));
  const now = Date.now();
  target.database.exec(
    "insert into restores (id,state,bytes,parts,part_bytes,created_at,updated_at) values(1,'uploading',?,1,?,?,?)",
    zip.length,
    zip.length,
    now,
    now,
  );
  const { files } = target.core;
  const key = "restores/1/part-1";
  await files.put(key, zip);
  const view = await restoreStatus(target);
  assert.ok(view.state === "uploading" && view.legacyUpload === true);
  const put = await putPart(target, 1, new Uint8Array(zip.length));
  assert.equal(put.status, 409);
  assert.partialDeepStrictEqual(await put.json(), { code: "legacy-upload" });
  const start = refusal(await target.send("POST", "/api/restore/1/start"));
  assert.equal(start.status, 409);
  assert.equal(start.body.code, "legacy-upload");
  assert.deepEqual(new Uint8Array(await new Response(await files.get(key)).arrayBuffer()), zip);
  assert.equal((await target.send("DELETE", "/api/restore/1")).status, 204);
  assert.deepEqual(await listedKeys(files, "restores/"), []);
  await startedRestore(target, zip);
  await restoredDone(target);
});

it("clears staged changes and selected parts on Cancel during a versioned check", async (t) => {
  const target = await fresh(t);
  const id = await uploadedRestore(target, await exportedZip(await fresh(t)));
  target.database.exec(
    "update restores set state='running',phase='generation-check',generation_files=1 where id=?",
    id,
  );
  target.database.exec("insert into restore_changes values ('notes', '[1]', 1)");
  assert.equal((await target.send("DELETE", "/api/restore/" + String(id))).status, 204);
  assert.equal(target.database.rowCount("restore_changes"), 0);
  assert.deepEqual(await listedKeys(target.core.files, "restores/"), []);
});

for (const state of ["running", "paused"]) {
  it("refuses a part for a " + state + " legacy Restore without replacing bytes", async (t) => {
    const target = await fresh(t);
    const zip = await exportedZip(await fresh(t));
    const id = await legacyUpload(target, zip);
    target.database.exec("update restores set state=?,phase='check' where id=?", state, id);
    const response = await putPart(target, id, new Uint8Array(zip.length));
    assert.equal(response.status, 409);
    assert.partialDeepStrictEqual(await response.json(), { code: "not-uploading" });
    const body = await target.core.files.get("restores/" + String(id) + "/part-1");
    assert.deepEqual(new Uint8Array(await new Response(body).arrayBuffer()), zip);
  });
}
