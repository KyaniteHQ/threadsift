import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import {
  GithubSaveResponseSchema,
  GithubSettingsViewSchema,
  GithubVerifyResultSchema,
} from "../src/core/contract/github-contract.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { lockedWriter } from "./locked-writer.ts";
import { seedGithubCooldown } from "./one-hop-fixtures.ts";
import { afterRefusedBatch } from "./refused-batch.ts";

const SETTINGS = "/api/settings/github";

const TOKEN = "github_pat_first_token_of_the_owner";

const NEXT_TOKEN = "github_pat_second_token_of_the_owner";

const SealedSchema = z.object({ sealed_token: z.string() });

const cooldowns = (instance: Instance) => instance.database.rowCount("github_cooldown");

const CooldownSchema = z.object({ until: z.number() });

const cooldownEnds = (instance: Instance) =>
  instance.database
    .rows(CooldownSchema, "select until from github_cooldown")
    .map(({ until }) => until);

const sealedTokens = (instance: Instance) =>
  instance.database
    .rows(SealedSchema, "select sealed_token from github_settings")
    .map(({ sealed_token: sealed }) => sealed);

const settingsOf = (instance: Instance) => instance.read("GET", SETTINGS, GithubSettingsViewSchema);

const save = (instance: Instance, token: string) => instance.send("PUT", SETTINGS, { token });

const removed = (instance: Instance) => instance.read("DELETE", SETTINGS, GithubSettingsViewSchema);

const verify = (instance: Instance) =>
  instance.read("POST", `${SETTINGS}/verify`, GithubVerifyResultSchema);

describe("the GitHub token is sealed on the Instance, never returned, and cannot be saved where the Instance has no sealing key", () => {
  let instance: Instance;
  let withoutKey: Instance;
  let sealer: NonNullable<Awaited<ReturnType<typeof sealedSecrets>>>;

  before(async () => {
    const opener = await sealedSecrets(SECRET_KEY);

    assert.ok(opener !== null);

    sealer = opener;
    instance = await Instance.start({ secretKey: SECRET_KEY });
    withoutKey = await Instance.start();
    await Promise.all([instance.setUp(), withoutKey.setUp()]);
  });

  after(async () => {
    await instance.close();
    await withoutKey.close();
  });

  it("starts with no token and tells Verify there is nothing to check", async () => {
    assert.deepEqual(await settingsOf(instance), { token: "none", secretReady: true });
    assert.deepEqual(await verify(instance), {
      kind: "refused",
      reason: "not-configured",
      status: null,
    });
  });

  it("saves a token sealed, answers that one is saved, and returns it in no answer", async () => {
    const saved = await save(instance, TOKEN);

    assert.deepEqual(GithubSaveResponseSchema.parse(JSON.parse(saved.body)), {
      token: "saved",
      secretReady: true,
    });

    const [sealed] = sealedTokens(instance);

    assert.equal(sealedTokens(instance).length, 1);
    assert.ok(sealed !== undefined && !sealed.includes(TOKEN));
    assert.equal(await sealer.open(sealed, SEALED_AS.githubToken), TOKEN);
    assert.ok(!saved.body.includes(TOKEN));
    assert.ok(!(await instance.send("GET", SETTINGS)).body.includes(TOKEN));
    assert.deepEqual(await settingsOf(instance), { token: "saved", secretReady: true });
  });

  it("replaces the saved token in the same row, and removes it, and removing again still succeeds", async () => {
    await save(instance, TOKEN);
    await save(instance, NEXT_TOKEN);

    const [replaced, ...others] = sealedTokens(instance);

    assert.deepEqual(others, []);
    assert.ok(replaced !== undefined);
    assert.equal(await sealer.open(replaced, SEALED_AS.githubToken), NEXT_TOKEN);

    assert.deepEqual(await removed(instance), {
      token: "none",
      secretReady: true,
    });
    assert.deepEqual(sealedTokens(instance), []);
    assert.deepEqual(await removed(instance), {
      token: "none",
      secretReady: true,
    });
  });

  it("refuses to save a token on an Instance with no sealing key, and keeps nothing", async () => {
    assert.deepEqual(await settingsOf(withoutKey), { token: "none", secretReady: false });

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

  before(async () => {
    const other = await sealedSecrets("ab".repeat(32));

    assert.ok(other !== null);

    foreignSeal = await other.seal(TOKEN, SEALED_AS.githubToken);
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  const seedForeign = () => {
    instance.database.exec(
      "insert or replace into github_settings (id, sealed_token) values (1, ?)",
      foreignSeal,
    );
  };

  it("reads the token as unreadable and answers Verify with secret-missing", async () => {
    seedForeign();

    assert.deepEqual(await settingsOf(instance), { token: "unreadable", secretReady: true });
    assert.deepEqual(await verify(instance), {
      kind: "refused",
      reason: "secret-missing",
      status: null,
    });
  });

  it("replaces it with a new token", async () => {
    seedForeign();

    await save(instance, NEXT_TOKEN);

    assert.deepEqual(await settingsOf(instance), { token: "saved", secretReady: true });
  });

  it("removes it", async () => {
    seedForeign();

    assert.deepEqual(await removed(instance), {
      token: "none",
      secretReady: true,
    });
  });
});

describe("a stored GitHub cooldown answers Verify with rate-limited, and a changed token clears it", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("refuses Verify with rate-limited and no status while the cooldown holds", async () => {
    await save(instance, TOKEN);
    seedGithubCooldown(instance);

    assert.deepEqual(await verify(instance), {
      kind: "refused",
      reason: "rate-limited",
      status: null,
    });
    assert.equal(cooldowns(instance), 1);
  });

  it("deletes the cooldown when the token is replaced", async () => {
    await save(instance, TOKEN);
    seedGithubCooldown(instance);
    assert.equal(cooldowns(instance), 1);
    await save(instance, NEXT_TOKEN);

    assert.equal(cooldowns(instance), 0);
  });

  it("deletes the cooldown when the token is removed", async () => {
    await save(instance, TOKEN);
    seedGithubCooldown(instance);
    assert.equal(cooldowns(instance), 1);

    await instance.send("DELETE", SETTINGS);

    assert.equal(cooldowns(instance), 0);
  });

  it("keeps the cooldown when there was no token to remove", async () => {
    await instance.send("DELETE", SETTINGS);
    seedGithubCooldown(instance);

    await instance.send("DELETE", SETTINGS);

    assert.equal(cooldowns(instance), 1);
  });

  it("keeps the cooldown an anonymous request recorded after another removal took the token while this removal waited to write", async () => {
    await save(instance, TOKEN);
    assert.equal(cooldowns(instance), 0);

    const until = Date.now() + 30 * MINUTE_MS;

    const writer = await lockedWriter(instance, [
      "delete from github_settings",
      `insert into github_cooldown (id, until) values (1, ${String(until)})`,
    ]);

    assert.deepEqual(await removed(instance), { token: "none", secretReady: true });
    await writer.committed;

    assert.deepEqual(cooldownEnds(instance), [until]);
  });

  it("answers the view and changes nothing when a token is saved right after a removal found none to remove", async () => {
    await instance.send("DELETE", SETTINGS);
    instance.database.exec("delete from github_cooldown");
    seedGithubCooldown(instance);

    const kept = cooldownEnds(instance);

    const view = await afterRefusedBatch(
      instance,
      () => {
        instance.database.exec(
          "insert into github_settings (id, sealed_token) values (1, 'sealed-by-another-request')",
        );
      },
      () => removed(instance),
    );

    assert.deepEqual(view, { token: "none", secretReady: true });
    assert.deepEqual(sealedTokens(instance), ["sealed-by-another-request"]);
    assert.deepEqual(cooldownEnds(instance), kept);
  });
});
