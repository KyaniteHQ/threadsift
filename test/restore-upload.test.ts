import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { RestoreErrorSchema, StartedRestoreSchema } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { botInstance } from "./bot-task-fixtures.ts";
import { exportedZip, readyExport, savedLibrary } from "./export-restore-fixtures.ts";
import { digestsMadeByTasks, sentVerifyTask } from "./grok-bot-provider-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  putPart,
  restoredDone,
  restoreStatus,
  settledRestore,
  startedOnCloudflare,
  uploadedRestore,
} from "./restore-fixtures.ts";

const codeOf = (body: string) => RestoreErrorSchema.parse(JSON.parse(body)).code;

const DigestTask = z.object({ item_id: z.number(), task_id: z.number().nullable() });

const digestTasks = (instance: Instance) =>
  instance.database.rows(DigestTask, "select item_id, task_id from digests order by item_id");

describe("an upload that is not whole or not allowed is refused before the check", () => {
  let source: Instance;
  let target: Instance;
  let zip: Uint8Array;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 2, fileText: 0 });
    zip = await exportedZip(source);
    target = await Instance.start();
    await target.setUp();
  });

  after(async () => {
    await source.close();
    await target.close();
  });

  it("answers 409 library-not-empty for an Instance that holds only an Item without a Digest", async (t) => {
    const held = await Instance.start();
    t.after(() => held.close());
    await held.setUp();
    const item = { url: "https://held.test/a", page: { title: "Held", markdown: "Held." } };
    assert.equal((await held.send("POST", "/api/items", item)).status, 201);
    const refused = await held.send("POST", "/api/restore", { bytes: zip.length, parts: 1 });

    assert.equal(refused.status, 409);
    assert.equal(codeOf(refused.body), "library-not-empty");
  });

  it("answers 400 when parts is not bytes divided by the part size, rounded up", async () => {
    const refused = await target.send("POST", "/api/restore", { bytes: 100, parts: 2 });

    assert.equal(refused.status, 400);
    assert.equal((await restoreStatus(target)).state, "none");
  });

  const created = async () => {
    const answer = await target.send("POST", "/api/restore", { bytes: zip.length, parts: 1 });

    assert.equal(answer.status, 201);

    return StartedRestoreSchema.parse(JSON.parse(answer.body)).id;
  };

  const cancelled = async (id: number) => {
    assert.equal((await target.send("DELETE", `/api/restore/${String(id)}`)).status, 204);
  };

  const receivedParts = async () => {
    const status = await restoreStatus(target);

    assert.ok(status.state === "uploading", `the Restore is uploading, not ${status.state}`);

    return status.received;
  };

  it("refuses a part of the wrong length with 400 and keeps the upload open with no part received", async () => {
    const id = await created();

    assert.equal((await putPart(target, id, zip.slice(1))).status, 400);

    assert.deepEqual(await receivedParts(), []);
    await cancelled(id);
  });

  it("refuses a start while a part is missing with 400 incomplete-upload, and on Cloudflare a zip above its entry limit with too-many-entries before the start batch ends a running Export", async () => {
    const id = await created();
    const started = await target.send("POST", `/api/restore/${String(id)}/start`);

    assert.equal(started.status, 400);
    assert.equal(codeOf(started.body), "incomplete-upload");
    await cancelled(id);

    const { id: exportId } = await readyExport(target);
    const { database } = await restoreStatus(target);

    target.database.exec(
      "update exports set state = 'running', finished_at = null where id = ?",
      exportId,
    );
    const large = await startedOnCloudflare(target);

    assert.deepEqual(
      [large.started, target.database.rowCount("exports", "state = 'running'")],
      [{ kind: "too-many-entries" }, 1],
    );
    assert.deepEqual(await restoreStatus(target), {
      state: "failed",
      libraryEmpty: true,
      id: large.id,
      database,
      failure: "too-many-entries",
      holdsLibrary: false,
    });
    assert.equal(target.database.rowCount("jobs", "kind = 'restore'"), 0);
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(large.id)}/`), []);
    await cancelled(large.id);
  });

  it("refuses a second upload with 409 restore-open while one is open", async () => {
    const id = await created();
    const second = await target.send("POST", "/api/restore", { bytes: 1, parts: 1 });

    assert.equal(second.status, 409);
    assert.equal(codeOf(second.body), "restore-open");
    await cancelled(id);
  });

  it("answers 404 to a part of a Restore that does not exist", async () => {
    assert.equal((await target.send("PUT", "/api/restore/9999/parts/1")).status, 404);
  });

  it("accepts the same part twice and starts once", async () => {
    const id = await created();

    assert.equal((await putPart(target, id, zip)).status, 204);
    assert.equal((await putPart(target, id, zip)).status, 204);

    assert.deepEqual(await receivedParts(), [1]);
    assert.equal((await target.send("POST", `/api/restore/${String(id)}/start`)).status, 202);
    assert.equal((await target.send("POST", `/api/restore/${String(id)}/start`)).status, 409);
    assert.equal((await settledRestore(target, ["done"])).state, "done");
  });
});

describe("a part that arrives after its Restore left the upload is not kept", () => {
  let target: Instance;
  let zip: Uint8Array;

  before(async () => {
    const source = await Instance.start();

    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 0 });
    zip = await exportedZip(source);
    await source.close();
    target = await Instance.start();
    await target.setUp();
  });

  after(() => target.close());

  it("deletes a part that finished its write after the Restore was cancelled", async (t) => {
    const { id } = await target.read("POST", "/api/restore", StartedRestoreSchema, {
      bytes: zip.length,
      parts: 1,
    });

    const stored = target.core.files.put.bind(target.core.files);

    const put = t.mock.method(
      target.core.files,
      "put",
      async (...args: Parameters<typeof stored>) => {
        await stored(...args);
        target.database.exec(
          "update restores set state = 'cancelled', finished_at = 1 where id = ?",
          id,
        );
      },
    );

    const late = await putPart(target, id, zip);

    assert.equal(late.status, 409);
    assert.equal(codeOf(await late.text()), "not-uploading");
    assert.equal(put.mock.callCount(), 1);
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), []);
  });

  it("answers 409 not-uploading to a part of a Restore that was cancelled before the write", async () => {
    const { id } = await target.read("POST", "/api/restore", StartedRestoreSchema, {
      bytes: zip.length,
      parts: 1,
    });

    assert.equal((await target.send("DELETE", `/api/restore/${String(id)}`)).status, 204);

    const late = await putPart(target, id, zip);

    assert.equal(late.status, 409);
    assert.equal(codeOf(await late.text()), "not-uploading");
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), []);
  });
});

describe("a Restore start deletes the AI tasks no Digest names, so the zip's task keeps its id", () => {
  let source: Instance;
  let target: Instance;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 0 });
    digestsMadeByTasks(source);
    target = await botInstance();
  });

  after(async () => {
    await source.close();
    await target.close();
  });

  it("keeps the Verify task through a Start the vault refuses and deletes it at the Start that runs", async () => {
    const zip = await exportedZip(source);
    const verify = await sentVerifyTask(target);
    const id = await uploadedRestore(target, zip);
    const start = () => target.send("POST", `/api/restore/${String(id)}/start`);

    target.database.exec(
      "insert into vault_settings (id, mode, folder, lease_until) values (1, 'folder', '/synthetic-vault', ?)",
      Number.MAX_SAFE_INTEGER,
    );
    const refused = await start();
    const kept = target.database.count(
      "select count(*) as n from ai_tasks where id = ?",
      verify.id,
    );

    target.database.exec("delete from vault_settings");
    const started = await start();
    const done = await restoredDone(target);

    assert.deepEqual([refused.status, codeOf(refused.body), kept], [409, "vault-busy", 1]);
    assert.ok(digestTasks(source).some(({ task_id }) => task_id === verify.id));
    assert.deepEqual(
      [started.status, done.dropped["ai_tasks"], digestTasks(target)],
      [202, 0, digestTasks(source)],
    );
  });
});

describe("a Restore start ends an Export that is still running, so no zip holds a half-restored library", () => {
  let source: Instance;
  let target: Instance;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 1, fileText: 0 });
    target = await Instance.start();
    await target.setUp();
  });

  after(async () => {
    await source.close();
    await target.close();
  });

  it("marks the running Export failed with cancelled in the start batch", async () => {
    const zip = await exportedZip(source);
    const { id: exportId } = await readyExport(target);

    target.database.exec(
      "update exports set state = 'running', finished_at = null where id = ?",
      exportId,
    );
    const id = await uploadedRestore(target, zip);
    const started = await target.send("POST", `/api/restore/${String(id)}/start`);
    const ended = target.database.rows(
      z.object({ state: z.string(), failure: z.string().nullable() }),
      "select state, failure from exports where id = ?",
      exportId,
    );

    await restoredDone(target);

    assert.deepEqual([started.status, ended], [202, [{ state: "failed", failure: "cancelled" }]]);
  });
});
