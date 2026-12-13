import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import type { TestContext } from "node:test";

import { restoreAnswerSchema } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import {
  archiveOff,
  archiveSetting,
  gaveUpInFiles,
  movedToPhase,
  restoreProgress,
  restoreStatus,
  restoredDone,
  failedAfterRetries,
  settledRestore,
  startedRestore,
  talliedByEarlierTables,
  unblockItemFiles,
  uploadedRestore,
} from "./restore-fixtures.ts";
import type { MovedPhase } from "./restore-fixtures.ts";
import { LIBRARY_CHANGED, databaseNameOf, sentFromLibrary } from "./session-fixtures.ts";
import { withInstance } from "./topic-accept-fixtures.ts";
import { holdClaim } from "./weekly-claim-fixtures.ts";

const NOT_A_ZIP = new TextEncoder().encode("this is not a zip");

const HELD_LINK = "https://x.com/someone/status/3500000009";

const AnswerSchema = restoreAnswerSchema("superseded", "not-resumable");

describe("the owner cancels, resumes and undoes a Restore", () => {
  let source: Instance;
  let zip: Uint8Array;
  let long: ReturnType<typeof firstLongText>;
  let target: Instance;

  before(async () => {
    source = await Instance.start();
    await source.setUp();

    long = firstLongText(await savedLibrary(source, { inlineText: 1, fileText: 1 }));
    assert.equal(
      (await source.send("PUT", "/api/settings/reddit", { archiveFill: true })).status,
      200,
    );
    zip = await exportedZip(source);
  });

  after(() => source.close());

  beforeEach(async () => {
    target = await Instance.start();
    await target.setUp();
  });

  afterEach(() => target.close());

  const send = (method: string, id: number, action = "") =>
    target.send(method, `/api/restore/${String(id)}${action}`);

  it("cancels an upload at once, deletes its parts, and cancels again with 204", async () => {
    const id = await uploadedRestore(target, zip);

    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), [
      `restores/${String(id)}/part-1`,
    ]);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await restoreStatus(target)).state, "cancelled");
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), []);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await target.send("POST", "/api/restore", { bytes: 1, parts: 1 })).status, 201);
  });

  it("cancels a Restore that the check refused with 204, shows it cancelled and keeps the database's name, because it wrote no row", async () => {
    const database = await databaseNameOf(target);
    const refused = await startedRestore(target, NOT_A_ZIP);

    await settledRestore(target, ["failed"]);
    assert.equal((await send("DELETE", refused)).status, 204);
    assert.deepEqual(await restoreStatus(target), {
      state: "cancelled",
      libraryEmpty: true,
      database,
      id: refused,
    });
    assert.equal(await databaseNameOf(target), database);
  });

  it("leaves an Item saved after the check refused the Restore when the owner cancels it", async () => {
    const refused = await startedRestore(target, NOT_A_ZIP);

    await settledRestore(target, ["failed"]);

    const saved = await paste(target, "after-refusal", { title: "Saved after the refusal" });

    assert.equal((await send("DELETE", refused)).status, 204);
    assert.equal((await target.detail(saved)).id, saved);
    assert.equal(target.database.rowCount("items"), 1);
  });

  it("answers 409 superseded to a Cancel and a Resume of an older Restore, and leaves the newer upload open", async () => {
    const older = await startedRestore(target, NOT_A_ZIP);

    await settledRestore(target, ["failed"]);

    const newer = await uploadedRestore(target, zip);
    const cancel = await send("DELETE", older);
    const resume = await send("POST", older, "/resume");

    assert.deepEqual([cancel.status, resume.status], [409, 409]);
    assert.deepEqual(
      [cancel.body, resume.body].map((body) => AnswerSchema.parse(JSON.parse(body)).code),
      ["superseded", "superseded"],
    );

    const status = await restoreStatus(target);

    assert.ok(status.state === "uploading", JSON.stringify(status));
    assert.equal(status.id, newer);
  });

  it("gives up a unit after 3 failed attempts, keeps the rows it wrote under the name its first rows gave the database, and takes a delete only from a tab that read that name", async (t) => {
    const loaded = await databaseNameOf(target);

    target.database.exec("update database_identity set no_older_on = 1");
    await gaveUpInFiles(t, target, zip);

    const held = await settledRestore(target, ["failed"]);
    const written = await databaseNameOf(target);

    assert.equal(held.libraryEmpty, false);
    assert.equal(target.database.rowCount("items"), 2);
    assert.notEqual(written, loaded);
    assert.equal(held.database, written);
    assert.equal(target.database.rowCount("database_identity", "no_older_on is null"), 1);

    const remove = ["DELETE", `/api/items/${String(long.id)}`, null] as const;

    assert.deepEqual(await sentFromLibrary(target, loaded, remove), LIBRARY_CHANGED);
    assert.equal((await sentFromLibrary(target, written, remove)).status, 204);
    assert.equal(target.database.rowCount("items"), 1);
  });

  it("keeps the parts of a Restore that gave up", async (t) => {
    const id = await gaveUpInFiles(t, target, zip);

    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), [
      `restores/${String(id)}/part-1`,
    ]);
  });

  it("resumes from the cursor of the last unit, so no table is written or counted twice, even after a tables phase of an earlier version, and names the database again when it ends", async (t) => {
    await archiveOff(target);

    const id = await gaveUpInFiles(t, target, zip);
    const written = await databaseNameOf(target);

    assert.deepEqual(await archiveSetting(target), { archiveFill: false });
    talliedByEarlierTables(target, id);
    unblockItemFiles(target);
    assert.equal((await send("POST", id, "/resume")).status, 202);

    const done = await restoredDone(target);
    const finished = await databaseNameOf(target);

    assert.notEqual(finished, written);
    assert.equal(done.database, finished);

    assert.equal(done.restored["items"], 2);
    assert.deepEqual([done.restored["reddit_settings"], done.dropped["reddit_settings"]], [1, 0]);
    assert.ok(Object.values(done.dropped).every((dropped) => dropped === 0));
    assert.equal(done.files, 1);
    assert.equal((await target.detail(long.id)).postText, long.text);
    assert.deepEqual(await archiveSetting(target), { archiveFill: true });
  });

  it("opens the library to a Paste once a resumed Restore is done", async (t) => {
    const id = await gaveUpInFiles(t, target, zip);

    unblockItemFiles(target);
    assert.equal((await send("POST", id, "/resume")).status, 202);
    await restoredDone(target);
    assert.equal(
      (await target.send("POST", "/api/items", { url: "https://x.com/someone/status/3500000001" }))
        .status,
      201,
    );
  });

  it("checks the release again before a unit, so a newer migration ends a resumed Restore with other-release before it writes a file", async (t) => {
    const id = await gaveUpInFiles(t, target, zip);

    unblockItemFiles(target);
    target.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");
    assert.equal((await send("POST", id, "/resume")).status, 202);

    const failed = await settledRestore(target, ["failed"]);

    assert.equal(failed.failure, "other-release");
    assert.deepEqual(await listedKeys(target.core.files, "items/"), []);
    assert.equal(target.database.rowCount("items"), 2);
  });

  const refusedInPhase = async (t: TestContext, instance: Instance, phase: MovedPhase) => {
    const sent = (method: string, id: number, action = "") =>
      instance.send(method, `/api/restore/${String(id)}${action}`);
    const id = await gaveUpInFiles(t, instance, zip);

    unblockItemFiles(instance);
    movedToPhase(instance, id, phase);
    instance.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");

    const held = restoreProgress(instance, id);

    assert.equal((await sent("POST", id, "/resume")).status, 202);

    const failed = await settledRestore(instance, ["failed"]);

    assert.equal(failed.failure, "other-release", phase);
    assert.deepEqual(restoreProgress(instance, id), { ...held, state: "failed" }, phase);
    assert.deepEqual(await listedKeys(instance.core.files, "items/"), []);
    assert.equal(instance.database.rowCount("items"), 2);
    assert.equal((await instance.send("POST", "/api/items", { url: HELD_LINK })).status, 503);
    assert.equal((await sent("DELETE", id)).status, 202);
    await settledRestore(instance, ["cancelled"]);
    assert.equal((await instance.send("POST", "/api/items", { url: HELD_LINK })).status, 201);
  };

  it("checks the release again in the tables, search and highlights phases, so a newer migration ends a resumed Restore with other-release and writes nothing further", async (t) => {
    await refusedInPhase(t, target, "tables");
    await (["search", "highlights"] as const).reduce(
      (previous, phase) =>
        previous.then(() => withInstance((other) => refusedInPhase(t, other, phase))),
      Promise.resolve(),
    );
  });

  it("checks the release again in the finish phase, so a newer migration ends a resumed Restore with other-release and writes nothing further", (t) =>
    refusedInPhase(t, target, "finish"));

  const undone = async (t: TestContext, beforeCancel = () => Promise.resolve()) => {
    const loaded = await databaseNameOf(target);
    const id = await gaveUpInFiles(t, target, zip);
    const written = await databaseNameOf(target);

    assert.notEqual(written, loaded);

    await beforeCancel();

    unblockItemFiles(target);
    holdClaim(target, "sweep");
    await target.core.files.put(
      "items/1/post-9-9.md",
      new TextEncoder().encode("an object that a unit put while the cancel started"),
    );

    assert.equal((await send("DELETE", id)).status, 202);

    const cancelled = await settledRestore(target, ["cancelled", "failed"]);

    assert.equal(cancelled.state, "cancelled", JSON.stringify(cancelled));
    assert.equal(cancelled.libraryEmpty, true);
    assert.deepEqual([cancelled.database, await databaseNameOf(target)], [written, written]);

    return id;
  };

  it("undoes a Restore that gave up by deleting the restored rows and keeping the Log start, the catalog version and the Reddit archive setting", async (t) => {
    await archiveOff(target);
    await undone(t, async () => {
      assert.deepEqual(await archiveSetting(target), { archiveFill: false });
    });

    for (const table of ["items", "topics", "tags", "digests", "log_entries", "ai_tasks"]) {
      assert.equal(target.database.rowCount(table), 0, table);
    }

    assert.equal(target.database.rowCount("log_start"), 1);
    assert.equal(target.database.rowCount("catalog_version"), 1);
    assert.deepEqual(await archiveSetting(target), { archiveFill: false });
  });

  it("undoes a Restore that gave up by deleting every file under items/ and its parts", async (t) => {
    const id = await undone(t);

    assert.deepEqual(await listedKeys(target.core.files, "items/"), []);
    await until(
      "the parts are deleted after the cancel commits",
      () => listedKeys(target.core.files, `restores/${String(id)}/`),
      (keys) => keys.length === 0,
    );
  });

  it("frees the library for a new upload once an undo is done", async (t) => {
    await undone(t);
    assert.equal((await target.send("POST", "/api/restore", { bytes: 1, parts: 1 })).status, 201);
  });

  it("shows cancelFailed when an undo gives up, refuses to resume it, and finishes at the next Cancel", async (t) => {
    const id = await gaveUpInFiles(t, target, zip);
    const cancel = await send("DELETE", id);

    assert.equal(cancel.status, 202);

    const failed = await failedAfterRetries(target);

    assert.deepEqual(
      [failed.failure, failed.cancelFailed, failed.resumable],
      ["gave-up", true, false],
    );

    const resume = await send("POST", id, "/resume");

    assert.equal(resume.status, 409);
    assert.equal(AnswerSchema.parse(JSON.parse(resume.body)).code, "not-resumable");

    unblockItemFiles(target);
    assert.equal((await send("DELETE", id)).status, 202);
    assert.equal((await settledRestore(target, ["cancelled", "failed"])).state, "cancelled");
    assert.equal(target.database.rowCount("items"), 0);
  });
});
