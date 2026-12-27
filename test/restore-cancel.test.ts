import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { loggedVaultFile } from "../src/core/log/log-writes.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import {
  restoreStatus,
  settledRestore,
  startedRestore,
  uploadedRestore,
} from "./restore-fixtures.ts";

const LogSchema = z.object({ id: z.number(), action: z.string(), title: z.string().nullable() });

const NOT_A_ZIP = new TextEncoder().encode("this is not a zip");

const logLines = (instance: Instance) =>
  instance.database.rows(LogSchema, "select id, action, title from log_entries order by id");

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

  it("restores into a library whose Log holds only Vault file lines, and drops those lines", async () => {
    await target.core.db.batch([
      ...loggedVaultFile(target.core.db, "vault-file-conflict", "Threadsift/index.md", sql`1`),
      ...loggedVaultFile(target.core.db, "vault-file-skipped", "Threadsift/log.md", sql`1`),
    ]);
    assert.equal(target.database.rowCount("log_entries"), 2);

    const id = await uploadedRestore(target, zip);

    assert.equal(target.database.rowCount("log_entries"), 2, "an upload changes no Log line");
    assert.equal((await send("POST", id, "/start")).status, 202);
    await settledRestore(target, ["done"]);

    assert.ok(logLines(source).length > 0);
    assert.deepEqual(logLines(target), logLines(source));
  });

  it("refuses a library whose Log holds another line beside a Vault file line", async () => {
    await target.core.db.batch([
      ...loggedVaultFile(target.core.db, "vault-file-conflict", "Threadsift/index.md", sql`1`),
    ]);

    const id = await uploadedRestore(target, zip);

    target.database.exec("insert into log_entries (at, action) values (1, 'merge')");

    assert.equal((await send("POST", id, "/start")).status, 409);
    assert.equal(target.database.rowCount("log_entries"), 2);
  });

  it("leaves an Item saved after the check refused the Restore when the owner cancels it", async () => {
    const refused = await startedRestore(target, NOT_A_ZIP);

    await settledRestore(target, ["failed"]);

    const saved = await paste(target, "after-refusal", { title: "Saved after the refusal" });

    assert.equal((await send("DELETE", refused)).status, 204);
    assert.equal((await target.detail(saved)).id, saved);
    assert.equal(target.database.rowCount("items"), 1);
  });
});
