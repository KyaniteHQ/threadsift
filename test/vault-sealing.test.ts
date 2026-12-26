import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { resealedOnce } from "../src/core/compose/sealed-reseal.ts";
import { base64url } from "../src/core/contract/encoding.ts";
import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { SEALED_AS } from "../src/core/kernel/sealed-secret.ts";
import { openMigrated, snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { claimedLease } from "./vault-lease-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";
const TARGET = { mode: "github", repository: "owner/notes", branch: "main" } as const;

const answered = () => Promise.resolve(networkResponseOf(wireResponseOf(new Response("{}"))));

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

  it("tries again after a failed read, and keeps the lease, because the repository and the branch are the same", async () => {
    const lease = await claimedLease(instance.core.db);
    const second = openMigrated(instance.databaseFile);

    vi.spyOn(second.db, "batch").mockRejectedValueOnce(new Error("The database is busy"));

    try {
      await assert.rejects(
        resealedOnce({ db: second.db, secrets: instance.core.secrets }),
        /The database is busy/u,
      );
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

  it("opens a token that an older release sealed after the Instance was updated", async () => {
    instance.database.exec(
      "update vault_settings set sealed_token = ?",
      await sealedBeforeBinding("github_pat_saved"),
    );

    const updated = await Instance.start({
      snapshot: await snapshotDatabase(instance.databaseFile),
      secretKey: SECRET_KEY,
    });

    try {
      const [row] = updated.database.rows(
        z.object({ sealed_token: z.string() }),
        "select sealed_token from vault_settings",
      );

      assert.equal(
        await updated.core.secrets?.open(row?.sealed_token ?? "", SEALED_AS.vaultToken),
        "github_pat_saved",
      );
    } finally {
      await updated.close();
    }

    await instance.read("PUT", SETTINGS, VaultResultSchema, {
      ...TARGET,
      token: "github_pat_typed",
    });
  });

  it("checks a repository without a typed token only when the saved token is for that repository and branch", async () => {
    const { network } = instance.core;
    const asked = [
      vi.spyOn(network, "get").mockImplementation(answered),
      vi.spyOn(network, "post").mockImplementation(answered),
    ];

    for (const other of [{ repository: "owner/another" }, { branch: "another" }]) {
      assert.deepEqual(
        await instance.read("POST", `${SETTINGS}/verify`, VaultResultSchema, {
          ...TARGET,
          ...other,
        }),
        { kind: "refused", reason: "not-configured" },
      );
    }

    assert.deepEqual(
      asked.map(({ mock }) => mock.calls.length),
      [0, 0],
    );
    await instance.read("POST", `${SETTINGS}/verify`, VaultResultSchema, TARGET);
    assert.notEqual(asked[0]?.mock.calls.length, 0);
  });
});
