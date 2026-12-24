import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";

import { snapshotBefore, instanceDatabase } from "./instance-database.ts";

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
