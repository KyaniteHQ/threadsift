import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance } from "./instance.ts";

const SETTINGS = "/api/settings/obsidian";
const VERIFY = `${SETTINGS}/verify`;
const TARGET = { mode: "github", repository: "owner/notes", branch: "main" } as const;

describe("a GitHub Vault mirror sealed under another key", () => {
  let foreign: Instance;

  before(async () => {
    const other = await sealedSecrets("ab".repeat(32));

    assert.ok(other !== null);

    foreign = await Instance.start({ secretKey: "cd".repeat(32) });
    await foreign.setUp();
    foreign.database.exec(
      "insert into vault_settings (id, mode, repository, branch, sealed_token) values (1, 'github', ?, ?, ?)",
      TARGET.repository,
      TARGET.branch,
      await other.seal("github_pat_saved", SEALED_AS.vaultToken),
    );
  });

  after(async () => {
    await foreign.close();
  });

  it("reads the token as unreadable", async () => {
    assert.deepEqual(await foreign.read("GET", SETTINGS, VaultViewSchema), {
      mode: "github",
      folderAvailable: true,
      repository: TARGET.repository,
      branch: TARGET.branch,
      token: "unreadable",
    });
  });

  it("answers Verify without a token with `secret-missing`", async () => {
    assert.deepEqual(await foreign.read("POST", VERIFY, VaultResultSchema, TARGET), {
      kind: "refused",
      reason: "secret-missing",
    });
  });
});

describe("a GitHub Vault mirror on an Instance with no sealing key", () => {
  let bare: Instance;

  before(async () => {
    const other = await sealedSecrets("ab".repeat(32));

    assert.ok(other !== null);

    bare = await Instance.start();
    await bare.setUp();
    bare.database.exec(
      "insert into vault_settings (id, mode, repository, branch, sealed_token) values (1, 'github', ?, ?, ?)",
      TARGET.repository,
      TARGET.branch,
      await other.seal("github_pat_saved", SEALED_AS.vaultToken),
    );
  });

  after(async () => {
    await bare.close();
  });

  it("reads the token as no-sealing-key, not as unreadable", async () => {
    assert.deepEqual(await bare.read("GET", SETTINGS, VaultViewSchema), {
      mode: "github",
      folderAvailable: true,
      repository: TARGET.repository,
      branch: TARGET.branch,
      token: "no-sealing-key",
    });
  });
});
