import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { base64url } from "../src/core/contract/encoding.ts";
import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { resealedOnce } from "../src/core/kernel/sealed-reseal.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { openMigrated } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { claimedLease } from "./vault-lease-fixtures.ts";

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

async function sealedBeforeBinding(plain: string): Promise<string> {
  const bytes = Uint8Array.from(SECRET_KEY.match(/../gu) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain),
  );

  return `v1.${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`;
}

describe("a GitHub Vault mirror whose saved token is sealed again while a write holds the lease", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    instance.database.exec(
      "insert into vault_settings (id, mode, repository, branch, sealed_token) values (1, 'github', ?, ?, ?)",
      TARGET.repository,
      TARGET.branch,
      await sealedBeforeBinding("github_pat_saved"),
    );
  });

  after(async () => {
    await instance.close();
  });

  it("keeps the lease, because the repository and the branch are the same", async () => {
    const lease = await claimedLease(instance.core.db);
    const second = openMigrated(instance.databaseFile);

    try {
      await resealedOnce({ db: second.db, secrets: instance.core.secrets });
    } finally {
      second.close();
    }

    assert.equal(instance.database.rowCount("vault_settings", "sealed_token like 'v2.%'"), 1);
    assert.equal(await lease.current(), true);
  });

  it("stores a saved token sealed", async () => {
    await instance.read("PUT", SETTINGS, VaultResultSchema, {
      ...TARGET,
      token: "github_pat_typed",
    });

    const [row] = instance.database.rows(
      z.object({ sealed_token: z.string() }),
      "select sealed_token from vault_settings",
    );
    const sealed = row?.sealed_token ?? "";

    assert.ok(!sealed.includes("github_pat"));
    assert.equal(
      await instance.core.secrets?.open(sealed, SEALED_AS.vaultToken),
      "github_pat_typed",
    );
  });

  it("does not make a new token wait for the limit that a write with the token before it met", async () => {
    const save = (token: string) =>
      instance.read("PUT", SETTINGS, VaultResultSchema, { ...TARGET, token });

    await save("github_pat_first");

    const lease = await claimedLease(instance.core.db);

    await save("github_pat_second");
    await lease.finish({ until: Date.now() + 60_000, limited: true });

    assert.equal(
      instance.database.rowCount("vault_settings", "next_attempt_at = 0 and rate_failures = 0"),
      1,
    );
  });
});
