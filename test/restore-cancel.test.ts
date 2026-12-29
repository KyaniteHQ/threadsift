import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoreStatus, settledRestore, uploadedRestore } from "./restore-fixtures.ts";

const LogSchema = z.object({ id: z.number(), action: z.string(), title: z.string().nullable() });

const logLines = (instance: Instance) =>
  instance.database.rows(LogSchema, "select id, action, title from log_entries order by id");

const MIRROR_ROWS = `
  insert into vault_settings (id, mode, repository, branch, sealed_token, lease_claim, lease_until)
    values (1, 'github', 'owner/notes', 'main', 'sealed', 'held', ${String(Number.MAX_SAFE_INTEGER)});
  insert into mirror_notes (kind, subject_key, retry_at) values ('item', 1, 0), ('index', 0, 0);
  insert into mirror_files (path, kind, subject_key, sequence) values ('Threadsift/Index.md', 'index', 0, 1);
  insert into log_entries (at, action, path)
    values (1, 'vault-file-conflict', 'Threadsift/Index.md'), (1, 'vault-file-skipped', 'Threadsift/Log.md');
`;

describe("the owner cancels, resumes and undoes a Restore", () => {
  let source: Instance;
  let zip: Uint8Array;
  let target: Instance;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();

    firstLongText(await savedLibrary(source, { inlineText: 1, fileText: 1 }));
    assert.equal(
      (await source.send("PUT", "/api/settings/reddit", { archiveFill: true })).status,
      200,
    );
    source.database.exec(
      "insert into log_entries (at, action, title, item_id) select 2, 'ingest', title, item_id from digests",
    );
    zip = await exportedZip(source);
  });

  afterAll(() => source.close());

  beforeEach(async () => {
    target = await Instance.start();
    await target.setUp();
  });

  afterEach(() => target.close());

  const send = (method: string, id: number, action = "") =>
    target.send(method, `/api/restore/${String(id)}${action}`);

  it("cancels an upload at once, deletes its parts, and cancels again with 204", async () => {
    const id = await uploadedRestore(target, zip);

    const keys = await listedKeys(target.core.files, `restores/${String(id)}/`);
    assert.equal(keys.length, 1);
    assert.match(keys[0] ?? "", /\/part-1-[a-f0-9]{32}$/u);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await restoreStatus(target)).state, "cancelled");
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(id)}/`), []);
    assert.equal((await send("DELETE", id)).status, 204);
    assert.equal((await target.send("POST", "/api/restore", { bytes: 1, parts: 1 })).status, 201);
  });

  it("restores into a library that holds only rows of the Vault mirror, also of a write under way, and drops their Log lines", async () => {
    target.database.script(MIRROR_ROWS);
    assert.equal(target.database.rowCount("log_entries"), 2);

    const id = await uploadedRestore(target, zip);

    assert.equal(target.database.rowCount("log_entries"), 2, "an upload changes no Log line");
    assert.equal((await send("POST", id, "/start")).status, 202);
    await settledRestore(target, ["done"]);

    assert.ok(logLines(source).length > 0);
    assert.deepEqual(logLines(target), logLines(source));
  });

  it("refuses a library whose Log holds another line beside a Vault file line", async () => {
    target.database.script(MIRROR_ROWS);

    const id = await uploadedRestore(target, zip);

    target.database.exec("insert into log_entries (at, action) values (1, 'merge')");

    assert.equal((await send("POST", id, "/start")).status, 409);
    assert.equal(target.database.rowCount("log_entries"), 3);
  });
});
