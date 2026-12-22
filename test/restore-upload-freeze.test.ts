import assert from "node:assert/strict";
import { it } from "node:test";

import { startRestore } from "../src/features/restore/core/restore-start.ts";
import { olderFilesAt } from "../src/features/restore/core/restore-state.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { putPart, restoreProgress } from "./restore-fixtures.ts";
import {
  fresh,
  restoredVersion,
  savedText,
  versionedUpload,
} from "./restore-generation-fixtures.ts";
import { legacyUpload } from "./restore-legacy.ts";

it("rejects a stale Start even when the replacement has the same size and contents", async (t) => {
  const zip = await exportedZip(await fresh(t));
  const target = await fresh(t);
  const id = await versionedUpload(target, zip);
  const { files } = target.core;
  const list = files.list.bind(files);
  const before = restoreProgress(target, id);
  const jobs = target.database.rowCount("jobs");
  const check = t.mock.method(files, "list", async (...args: Parameters<typeof list>) => {
    check.mock.restore();
    const page = await list(...args);
    assert.equal((await putPart(target, id, zip)).status, 204);
    return page;
  });
  assert.deepEqual(await startRestore(target.core, id), { kind: "incomplete-upload" });
  assert.deepEqual(restoreProgress(target, id), before);
  assert.equal(target.database.rowCount("jobs"), jobs);
});

it("freezes the selection and file layout across upgrades and rollback", async (t) => {
  const zip = await exportedZip(await fresh(t));
  const target = await fresh(t);
  const id = await versionedUpload(target, zip);
  const update = (set: string) => {
    target.database.exec("update restores set " + set + " where id = ?", id);
  };
  const blocked = (set: string) => {
    assert.throws(() => {
      update(set);
    }, /Restore upload is frozen/u);
  };
  blocked("state = 'failed', failure = 'too-many-entries'");
  blocked("part_manifest = null");
  blocked("updated_at = updated_at + 1");
  blocked("state = 'running', phase = 'check'");
  update("state = 'running', phase = 'generation-check', generation_files = 1");
  blocked("part_manifest = '{}'");
  blocked("generation_files = 0");
  blocked("state = 'uploading'");
  blocked("phase = 'files'");
  update("state = 'paused', parts_released = 1");
  blocked("parts_released = 0");
  blocked("state = 'running'");
});

it("refuses to start a generation Restore without a versioned upload", async (t) => {
  const target = await fresh(t);
  const id = await legacyUpload(target, await exportedZip(await fresh(t)));
  assert.throws(() => {
    target.database.exec(
      "update restores set state = 'running', phase = 'generation-check', generation_files = 1 where id = ?",
      id,
    );
  }, /Restore upload is frozen/u);
});

it("waits for older legacy writes but skips earlier isolated files", async (t) => {
  const target = await fresh(t);
  const { zip } = await savedText(await fresh(t));
  await restoredVersion(target, zip);
  const { db } = target.core;
  const next = { id: 2, generationFiles: true };
  assert.equal(await olderFilesAt(db, next), null);
  const previous = await olderFilesAt(db, { ...next, generationFiles: false });
  assert.ok(previous !== null);
  target.database.exec(
    "insert into restores (state,phase,bytes,parts,part_bytes,created_at,updated_at,finished_at) values ('cancelled','files',1,1,1,1,2,2)",
  );
  assert.equal(await olderFilesAt(db, { ...next, id: 3 }), 2);
});

it("refuses a Restore inserted with an unknown file layout", async (t) => {
  const target = await fresh(t);
  assert.throws(() => {
    target.database.exec(
      "insert into restores (state,bytes,parts,part_bytes,created_at,updated_at,generation_files) values ('uploading',1,1,1,1,1,2)",
    );
  }, /Invalid initial Restore layout/u);
});

it("rejects a private file phase on a legacy Restore insert", async (t) => {
  const target = await fresh(t);
  assert.throws(() => {
    target.database.exec(
      "insert into restores (state,phase,bytes,parts,part_bytes,created_at,updated_at) values ('running','generation-check',1,1,1,1,1)",
    );
  }, /Invalid initial Restore layout/u);
});
