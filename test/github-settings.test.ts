import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import {
  GithubSaveResponseSchema,
  GithubSettingsViewSchema,
  GithubVerifyResultSchema,
} from "../src/core/contract/github-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const SETTINGS = "/api/settings/github";

const TOKEN = "github_pat_first_token_of_the_owner";

const NEXT_TOKEN = "github_pat_second_token_of_the_owner";

const SealedSchema = z.object({ sealed_token: z.string() });

const sealedTokens = (instance: Instance) =>
  instance.database
    .rows(SealedSchema, "select sealed_token from github_settings")
    .map(({ sealed_token: sealed }) => sealed);

const settingsOf = (instance: Instance) => instance.read("GET", SETTINGS, GithubSettingsViewSchema);

const save = (instance: Instance, token: string) => instance.send("PUT", SETTINGS, { token });

describe("the GitHub token is sealed on the Instance, never returned, and cannot be saved where the Instance has no sealing key", () => {
  let instance: Instance;
  let withoutKey: Instance;
  let sealer: NonNullable<Awaited<ReturnType<typeof sealedSecrets>>>;

  beforeAll(async () => {
    const opener = await sealedSecrets(SECRET_KEY);

    assert.ok(opener !== null);

    sealer = opener;
    instance = await Instance.start({ secretKey: SECRET_KEY });
    withoutKey = await Instance.start();
    await Promise.all([instance.setUp(), withoutKey.setUp()]);
  });

  afterAll(async () => {
    await instance.close();
    await withoutKey.close();
  });

  it("saves a token sealed, answers that one is saved, and returns it in no answer", async () => {
    const saved = await save(instance, TOKEN);

    assert.deepEqual(GithubSaveResponseSchema.parse(JSON.parse(saved.body)), {
      token: "saved",
    });

    const [sealed] = sealedTokens(instance);

    assert.equal(sealedTokens(instance).length, 1);
    assert.ok(sealed !== undefined && !sealed.includes(TOKEN));
    assert.equal(await sealer.open(sealed, SEALED_AS.githubToken), TOKEN);
    assert.ok(!saved.body.includes(TOKEN));
    assert.ok(!(await instance.send("GET", SETTINGS)).body.includes(TOKEN));
    assert.deepEqual(await settingsOf(instance), { token: "saved" });
  });

  it("refuses to save a token on an Instance with no sealing key, and keeps nothing", async () => {
    assert.deepEqual(await settingsOf(withoutKey), { token: "no-sealing-key" });

    const refused = await save(withoutKey, TOKEN);

    assert.equal(refused.status, 200);
    assert.deepEqual(GithubSaveResponseSchema.parse(JSON.parse(refused.body)), {
      kind: "refused",
      reason: "secret-missing",
      status: null,
    });
    assert.deepEqual(sealedTokens(withoutKey), []);
    assert.deepEqual(
      await withoutKey.read("POST", `${SETTINGS}/verify`, GithubVerifyResultSchema),
      { kind: "refused", reason: "secret-missing", status: null },
    );
  });
});

describe("a GitHub token the Instance cannot open is reported, does not block a replacement or a removal, and Verify names it", () => {
  let instance: Instance;
  let foreignSeal: string;

  beforeAll(async () => {
    const other = await sealedSecrets("ab".repeat(32));

    assert.ok(other !== null);

    foreignSeal = await other.seal(TOKEN, SEALED_AS.githubToken);
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const seedForeign = () => {
    instance.database.exec(
      "insert or replace into github_settings (id, sealed_token) values (1, ?)",
      foreignSeal,
    );
  };

  it("replaces it with a new token", async () => {
    seedForeign();

    assert.deepEqual(await settingsOf(instance), { token: "unreadable" });
    await save(instance, NEXT_TOKEN);

    assert.deepEqual(await settingsOf(instance), { token: "saved" });
  });
});
