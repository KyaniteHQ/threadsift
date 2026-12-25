import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { resealedOnce } from "../src/core/compose/sealed-reseal.ts";
import { base64url } from "../src/core/contract/encoding.ts";
import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { SEALED_AS } from "../src/core/kernel/sealed-secret.ts";
import { openMigrated } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { claimedLease } from "./vault-lease-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";
const TARGET = { mode: "github", repository: "owner/notes", branch: "main" } as const;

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

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    instance.database.exec(
      "insert into vault_settings (id, mode, repository, branch, sealed_token) values (1, 'github', ?, ?, ?)",
      TARGET.repository,
      TARGET.branch,
      await sealedBeforeBinding("github_pat_saved"),
    );
  });

  afterAll(async () => {
    await instance.close();
  });

  it("stores a saved token sealed", async () => {
    await instance.read("PUT", SETTINGS, VaultResultSchema, {
      ...TARGET,
      token: "github_pat_typed",
    });

    assert.equal(
      instance.database.rowCount(
        "vault_settings",
        "sealed_token like 'v2.%' and instr(sealed_token, 'github_pat') = 0",
      ),
      1,
    );
    instance.database.exec(
      "update vault_settings set sealed_token = ?",
      await sealedBeforeBinding("github_pat_saved"),
    );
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

    const answer = await instance.send("GET", SETTINGS);

    assert.equal(VaultViewSchema.parse(JSON.parse(answer.body)).token, "saved");
    assert.ok(!answer.body.includes("github_pat_saved"));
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
});
