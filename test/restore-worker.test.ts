import assert from "node:assert/strict";
import { it } from "node:test";

import { sql } from "drizzle-orm";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import { underCheckLease } from "../src/features/x/core/x-check-lease.ts";
import { putPart, restoredDone, settledRestore, uploadedRestore } from "./restore-fixtures.ts";
import { fresh, savedX } from "./restore-generation-fixtures.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

it("freezes uploads on D1 and retires R2 files on cancellation and X withdrawal", async (t) => {
  const { target, refresh, bucket } = await workerRestore(t);
  const { zip, status, key, id: itemId } = await savedX(await fresh(t));
  const { db, files } = target.core;
  const put = files.put.bind(files);
  const noMappings = async () => {
    assert.deepEqual(await db.all(sql`select id from item_file_objects`), []);
  };
  await db.run(
    sql`insert into restores (state,bytes,parts,part_bytes,created_at,updated_at) values ('uploading',1,1,1,${Date.now()},${Date.now()})`,
  );
  const legacy = await putPart(target, 1, new Uint8Array([5]));
  assert.equal(legacy.status, 409);
  assert.partialDeepStrictEqual(await legacy.json(), { code: "legacy-upload" });
  assert.equal((await target.send("POST", "/api/restore/1/start")).status, 409);
  assert.equal((await target.send("DELETE", "/api/restore/1")).status, 204);
  const first = "/api/restore/" + String(await uploadedRestore(target, zip));
  let orphan = "";
  const cancel = t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    if (args[0].startsWith("objects/")) {
      orphan = args[0];
      assert.equal((await target.send("DELETE", first)).status, 202);
    }
    await put(...args);
  });
  assert.equal((await target.send("POST", first + "/start")).status, 202);
  const result = await settledRestore(target, ["cancelled", "failed", "done", "paused"]);
  assert.equal(result.state, "cancelled");
  cancel.mock.restore();
  await refresh();
  await noMappings();
  assert.ok(orphan.startsWith("objects/"));
  await put(orphan, new Uint8Array([5]));
  await cleanFiles(target.core);
  assert.deepEqual(await listedKeys(files, "objects/"), []);
  const id = await uploadedRestore(target, zip);
  const start = t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    start.mock.restore();
    assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
    await put(...args);
  });
  const late = await putPart(target, id, new Uint8Array(zip.length));
  assert.equal(late.status, 409);
  assert.partialDeepStrictEqual(await late.json(), { code: "not-uploading" });
  await restoredDone(target);
  await refresh();
  assert.deepEqual(await listedKeys(files, "restores/"), []);
  await put(key, new Uint8Array([4]));
  await cleanFiles(target.core);
  assert.equal(await files.get(key), null);
  assert.equal((await target.detail(itemId)).postText, key);
  const stored = await bucket.list({ prefix: "objects/", limit: 2 });
  assert.equal(stored.objects.length, 1);
  assert.deepEqual(
    await listedKeys(files, "objects/"),
    stored.objects.map(({ key: name }) => name),
  );
  const run = crypto.randomUUID();
  await db.run(
    sql`insert or replace into x_checks (id,trigger,run,state,started_at,touched_at) values (2,'manual',${run},'running',1,1)`,
  );
  const now = Date.now();
  const outcome = await underCheckLease(db, now, (lease) =>
    appliedResults(
      target.core,
      [{ id: status, action: "delete" }],
      now,
      { fence: { trigger: "manual", run }, lease, deadline: now + 20_000 },
      null,
    ),
  );
  assert.equal(outcome?.kind, "applied");
  assert.deepEqual(await listedKeys(files, "objects/"), []);
  await cleanFiles(target.core);
  await noMappings();
});
