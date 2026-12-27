import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { RestoreErrorSchema, RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { holdLibrary, restoreStatus, settledRestore } from "./restore-fixtures.ts";
import { refusal } from "./restoring-fixtures.ts";

const xLink = (id: number): string => `https://x.com/someone/status/${String(id)}`;

describe("a Restore that failed with other-release holds the library once it tallied a record, until the owner cancels it", () => {
  let instance: Instance;
  const link = { url: xLink(3_600_000_020) };

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  it("refuses a Paste and a second upload into a library that looks empty, and takes the Paste after Cancel", async () => {
    holdLibrary(instance, "failed", "other-release", "tables", true);

    const askedAt = Date.now();

    instance.database.exec("update log_start set started_at = 1000");

    const held = await instance.read("GET", "/api/restore", RestoreStatusSchema);

    assert.deepEqual(held.state === "failed" && [held.libraryEmpty, held.holdsLibrary], [
      true,
      true,
    ]);

    const upload = await instance.send("POST", "/api/restore", { bytes: 1, parts: 1 });

    assert.equal(upload.status, 409);
    assert.equal(RestoreErrorSchema.parse(JSON.parse(upload.body)).code, "restore-open");

    const refused = await instance.send("POST", "/api/items", link);

    assert.equal(refused.status, 503);
    assert.equal(refusal(refused).body.code, "restoring");

    assert.equal((await instance.send("DELETE", "/api/restore/1")).status, 202);
    await settledRestore(instance, ["cancelled"]);
    assert.equal(
      instance.database.rowCount("log_start", "started_at >= ?", askedAt),
      1,
      "the Log of the emptied library no longer starts when the restored one did",
    );

    assert.equal((await instance.send("POST", "/api/items", link)).status, 201);
  });
});

const JobSchema = z.object({ state: z.string(), attempts: z.number() });

it("writes and deletes no file for a running Restore that an older version started, and keeps the files under items/ when the owner cancels it", async (t) => {
  const instance = await Instance.start();
  t.onTestFinished(() => instance.close());
  await instance.setUp();
  const zip = await exportedZip(instance);
  const { files } = instance.core;
  const stored = "items/7/post-1-1.md";

  holdLibrary(instance, "running", null, "tables", true);
  instance.database.exec(
    `update restores set phase = 'files', cursor = '{"owner":0,"key":""}', bytes = ?, part_bytes = ? where id = 1`,
    zip.length,
    zip.length,
  );
  instance.database.exec("insert into tags (id, key, name) values (1, 'sun', 'Sun')");
  await files.put("restores/1/part-1", zip);
  await files.put(stored, new TextEncoder().encode("sun"));

  const { database, ...held } = await restoreStatus(instance);

  assert.deepEqual(held, { state: "older-version", id: 1, libraryEmpty: false });
  assert.ok(database.length > 0);

  instance.database.exec(
    "insert into jobs (kind, restore_id, state, next_attempt_at) values ('restore', 1, 'queued', 1)",
  );
  await instance.tick();

  const job = await until(
    "the queued job of the Restore has run",
    () =>
      instance.database.rows(JobSchema, "select state, attempts from jobs where restore_id = 1")[0],
    (found) => found?.state === "done" || (found?.attempts ?? 0) > 0,
  );

  assert.equal(job?.state, "done");
  assert.deepEqual(await listedKeys(files, "items/"), [stored]);
  assert.equal(instance.database.rowCount("restores", "state = 'running' and phase = 'files'"), 1);

  const resume = await instance.send("POST", "/api/restore/1/resume");

  assert.equal(resume.status, 409);
  assert.equal(RestoreErrorSchema.parse(JSON.parse(resume.body)).code, "older-version");

  assert.equal((await instance.send("DELETE", "/api/restore/1")).status, 202);
  await settledRestore(instance, ["cancelled"]);

  assert.equal(instance.database.rowCount("tags"), 0);
  assert.deepEqual(await listedKeys(files, "items/"), [stored]);
  assert.deepEqual(await listedKeys(files, "restores/"), []);
});
