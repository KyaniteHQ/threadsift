import assert from "node:assert/strict";
import { existsSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, before, describe, it } from "node:test";

import {
  GITHUB_FILE_BYTES,
  VaultResultSchema,
  VaultViewSchema,
} from "../src/core/contract/vault-contract.ts";
import { createApp } from "../src/http/app.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { claimedLease, parkedNotes } from "./vault-lease-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";

describe("a Vault destination is a repository and a branch, or a folder, and only a Folder write makes a save wait", () => {
  let instance: Instance;
  let scratch: ReturnType<typeof mkdtempDisposableSync>;

  const folderView = (folderAvailable: boolean) => ({
    mode: "folder",
    folderAvailable,
    folder: scratch.path,
    conflicts: [],
    token: "no-sealing-key",
  });

  const saveFolder = () =>
    instance.read("PUT", SETTINGS, VaultResultSchema, { mode: "folder", folder: scratch.path });

  const leased = (columns: string, ...values: ReadonlyArray<string>) => {
    instance.database.exec("delete from vault_settings");
    instance.database.exec(
      `insert into vault_settings (id, mode, ${columns}) values (1, ${values.map(() => "?").join(", ")})`,
      ...values,
    );

    return claimedLease(instance.core.db);
  };

  const withLargeImage = async (name: string, largeSize: number) => {
    const id = await paste(instance, name, { title: name });
    const keys = [0, 1].map((position) => `items/${String(id)}/img-1-1-${String(position)}.png`);

    await Promise.all(keys.map((key) => instance.core.files.put(key, new Uint8Array([1, 2, 3]))));

    for (const [position, key] of keys.entries()) {
      instance.database.exec(
        "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, ?, 'stored', ?, 'image/png', ?)",
        id,
        `https://example.com/${key}`,
        position,
        key,
        position === 0 ? 3 : largeSize,
      );
    }

    return id;
  };

  const mirrored = (id: number) =>
    [`note-${String(id)}.md`, "img-1-1-0.png", "img-1-1-1.png"].map((name) =>
      existsSync(`${scratch.path}/Threadsift/items/${String(id)}/${name}`),
    );

  before(async () => {
    scratch = mkdtempDisposableSync(`${tmpdir()}/threadsift-vault-destination-`);
    instance = await Instance.start();
    await instance.setUp();
  });

  after(async () => {
    await instance.close();
    scratch.remove();
  });

  it("saves a Folder destination while a GitHub write holds the lease and ends that lease, and refuses it while a Folder write does", async () => {
    const github = await leased(
      "repository, branch, sealed_token",
      "github",
      "owner/held",
      "main",
      "sealed",
    );

    assert.deepEqual(await saveFolder(), folderView(true));
    assert.equal(await github.current(), false);

    const folder = await leased("folder", "folder", `${scratch.path}/held`);

    assert.deepEqual(await saveFolder(), { kind: "refused", reason: "vault-busy" });
    assert.equal(await folder.current(), true);
  });

  it("does not let the lease of a removed GitHub destination hold or end the lease of the same destination saved again", async () => {
    const github = [
      "repository, branch, sealed_token",
      "github",
      "owner/again",
      "main",
      "sealed",
    ] as const;
    const removed = await leased(...github);

    assert.equal((await instance.send("DELETE", SETTINGS)).status, 200);

    const again = await leased(...github);

    assert.equal(await removed.current(), false);
    await removed.finish({ until: null, limited: false });
    assert.equal(await again.current(), true);
  });

  it("shows a saved Folder destination as a folder this Instance cannot open when it has no folder adapter", async () => {
    instance.database.exec("delete from vault_settings");
    assert.deepEqual(await saveFolder(), folderView(true));

    const elsewhere = createApp({ ...instance.core, vaultFolder: null });
    const answer = await elsewhere.request(SETTINGS, {
      headers: { origin: ORIGIN, cookie: instance.ownerCookie },
    });

    assert.deepEqual(VaultViewSchema.parse(await answer.json()), folderView(false));
  });

  it("skips no file of a Folder destination for GitHub's size limit, and names the Item in the log line of the note it sets aside", async (t) => {
    const parked = parkedNotes(t);
    const id = await withLargeImage("over-github", GITHUB_FILE_BYTES + 1);

    instance.database.exec("delete from vault_settings");
    assert.deepEqual(await saveFolder(), folderView(true));

    await until(
      "the Item's note is set aside",
      async () => {
        await nextSweep(instance);

        return instance.database.rowCount("mirror_notes", "kind = 'item' and retry_at > 0");
      },
      (waiting) => waiting === 1,
    );

    assert.deepEqual(mirrored(id), [false, false, false]);
    assert.equal(instance.database.rowCount("log_entries", "action = 'vault-file-skipped'"), 0);
    assert.deepEqual(parked()[0], {
      event: "vault-note-parked",
      kind: "item",
      subjectKey: id,
      reason: "file-too-large",
    });
  });
});
