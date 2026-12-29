import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { VaultResultSchema, VaultViewSchema } from "../src/core/contract/vault-contract.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { VAULT_SETTINGS } from "./vault-fixtures.ts";

const TARGET = { mode: "github", repository: "owner/notes", branch: "main" } as const;

const answered = () => Promise.resolve(networkResponseOf(wireResponseOf(new Response("{}"))));

describe("a GitHub Vault token saved in Settings", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await instance.read("PUT", VAULT_SETTINGS, VaultResultSchema, {
      ...TARGET,
      token: "github_pat_typed",
    });
  });

  afterAll(async () => {
    await instance.close();
  });

  it("is stored sealed, and Settings answers only that it is saved", async () => {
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

    const answer = await instance.send("GET", VAULT_SETTINGS);

    assert.equal(answer.status, 200);
    assert.equal(VaultViewSchema.parse(JSON.parse(answer.body)).token, "saved");
    assert.ok(!answer.body.includes("github_pat"));
  });

  it("checks a repository without a typed token only when the saved token is for that repository and branch", async () => {
    const { network } = instance.core;
    const asked = [
      vi.spyOn(network, "get").mockImplementation(answered),
      vi.spyOn(network, "post").mockImplementation(answered),
    ];

    for (const other of [{ repository: "owner/another" }, { branch: "another" }]) {
      assert.deepEqual(
        await instance.read("POST", `${VAULT_SETTINGS}/verify`, VaultResultSchema, {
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
    await instance.read("POST", `${VAULT_SETTINGS}/verify`, VaultResultSchema, TARGET);
    assert.notEqual(asked[0]?.mock.calls.length, 0);
  });
});

async function sealers() {
  const [own, other] = await Promise.all([
    sealedSecrets(SECRET_KEY),
    sealedSecrets("ab".repeat(32)),
  ]);

  assert.ok(own !== null && other !== null);

  return { own, other };
}

function changed(part: string): string {
  return (part.startsWith("A") ? "B" : "A") + part.slice(1);
}

describe("a sealed secret", () => {
  const { providerKey, grokBotKey, ...withoutAddress } = SEALED_AS;
  const ADDRESS = "https://provider.example.com/v1";

  it("opens only under its own key and purpose", async () => {
    const { own, other } = await sealers();
    const purposes = Object.values(withoutAddress);

    for (const purpose of purposes) {
      const sealed = await own.seal("secret", purpose);

      assert.deepEqual(
        await Promise.all(purposes.map((each) => own.open(sealed, each))),
        purposes.map((each) => (each === purpose ? "secret" : null)),
      );
      assert.equal(await other.open(sealed, purpose), null);
    }
  });

  it("opens a key that is bound to an address only for that address", async () => {
    const { own, other } = await sealers();

    for (const [purpose, neighbour] of [
      [providerKey, grokBotKey],
      [grokBotKey, providerKey],
    ] as const) {
      const sealed = await own.seal("secret", purpose, ADDRESS);

      assert.equal(await own.open(sealed, purpose, ADDRESS), "secret");
      assert.equal(await own.open(sealed, purpose, "https://moved.example.com/v1"), null);
      assert.equal(await own.open(sealed, neighbour, ADDRESS), null);
      assert.equal(await other.open(sealed, purpose, ADDRESS), null);
    }
  });

  it("does not open after a change to its tag, its nonce or its text", async () => {
    const { own } = await sealers();
    const [tag = "", iv = "", text = ""] = (await own.seal("secret", SEALED_AS.vaultToken)).split(
      ".",
    );

    assert.equal(await own.open([tag, iv, text].join("."), SEALED_AS.vaultToken), "secret");

    for (const parts of [
      ["v0", iv, text],
      [tag, changed(iv), text],
      [tag, iv, changed(text)],
      [tag, iv],
      [tag, iv, text, "more"],
    ]) {
      assert.equal(await own.open(parts.join("."), SEALED_AS.vaultToken), null);
    }
  });
});
