import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { snapshotBefore, instanceDatabase } from "./instance-database.ts";
import { readLocation } from "./restore-file-location.ts";
import { fresh, savedText, restoredVersion, text } from "./restore-generation-fixtures.ts";

for (const state of ["running", "paused"] as const) {
  it(
    "preserves a " + state + " legacy Restore and its Job when introducing file generations",
    () => {
      const seed = `insert into restores(id,state,phase,bytes,parts,part_bytes,created_at,updated_at) values(1,'${state}','files',100,1,100,1,1);
    insert into jobs(kind,restore_id,state,next_attempt_at) values('restore',1,'${state === "running" ? "queued" : "done"}',1);`;
      using instance = instanceDatabase(snapshotBefore("0027", seed));
      using db = new DatabaseSync(instance.file);
      const row = db
        .prepare(
          "select restores.state, generation_files, part_manifest, parts_released, jobs.restore_id from restores join jobs on restores.id=jobs.restore_id",
        )
        .get();
      assert.deepEqual(
        { ...row },
        { state, generation_files: 0, restore_id: 1, part_manifest: null, parts_released: 0 },
      );
      assert.deepEqual(db.prepare("pragma foreign_key_check").all(), []);
    },
  );
}

it("uses only the newest publication when two Restores bring back the same logical file", async (t) => {
  const { zip, id, key } = await savedText(await fresh(t));
  const target = await fresh(t);
  await restoredVersion(target, zip);
  const { files } = target.core;
  const [first] = await listedKeys(files, "objects/");
  assert.ok(first !== undefined);
  assert.equal((await target.send("DELETE", "/api/items/" + String(id))).status, 204);
  await files.put(first, new TextEncoder().encode("Previous Restore"));
  await files.put(key, new TextEncoder().encode("Legacy bytes"));
  const put = files.put.bind(files);
  const observations: Array<string | null> = [];
  const staging = t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    if (args[0].startsWith("objects/")) {
      staging.mock.restore();
      observations.push(await readLocation(target.core.db, key));
      assert.equal(target.database.rowCount("item_file_objects", "published=0"), 1);
      assert.equal(target.database.rowCount("item_file_objects", "published=1"), 1);
    }
    await put(...args);
  });
  await restoredVersion(target, zip);
  assert.equal((await target.detail(id)).postText, text);
  assert.deepEqual(observations, [null]);
  await cleanFiles(target.core);
  assert.equal(await files.get(first), null);
  assert.equal((await target.detail(id)).postText, text);
});
