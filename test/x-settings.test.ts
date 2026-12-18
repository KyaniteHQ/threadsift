import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { XApiSettingsViewSchema } from "../src/core/contract/x-api-contract.ts";
import { XSettingsViewSchema } from "../src/core/contract/x-settings-contract.ts";
import type { XReaderChoice } from "../src/core/contract/x-settings-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { saveBot } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const PATH = "/api/settings/x";

async function chosenAs(instance: Instance, reader: XReaderChoice) {
  const saved = await instance.send("PUT", PATH, { reader });

  assert.equal(saved.status, 200);
  assert.equal(XSettingsViewSchema.parse(JSON.parse(saved.body)).reader, reader);

  return (await instance.read("GET", PATH, XSettingsViewSchema)).reader;
}

describe("the X settings report the reader of X links and let the owner choose it, to the signed-in owner only", () => {
  let instance: Instance;
  let token = "";

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "x-settings",
    }));
  });

  after(() => instance.close());

  it("answers auto and no reader on an Instance without a Grok Bot or an X API token", async () => {
    assert.deepEqual(await instance.read("GET", PATH, XSettingsViewSchema), {
      reader: "auto",
      bot: "not-configured",
      api: "none",
      auto: { reader: null, because: "no-reader" },
    });
  });

  it("lets auto take the X API once a token is saved and the Grok Bot once it is ready", async () => {
    const saved = await instance.send("PUT", "/api/settings/x-api", {
      token: "synthetic-bearer-token",
    });

    assert.equal(saved.status, 200);
    assert.deepEqual((await instance.read("GET", PATH, XSettingsViewSchema)).auto, {
      reader: "x-api",
      because: "api-token-saved",
    });

    await saveBot(instance);

    const view = await instance.read("GET", PATH, XSettingsViewSchema);

    assert.equal(view.bot, "ready");
    assert.deepEqual(view.auto, { reader: "grok-bot", because: "bot-ready" });
  });

  it("saves each choice, reads it back, and returns to auto", async () => {
    assert.equal(await chosenAs(instance, "grok-bot"), "grok-bot");
    assert.equal(await chosenAs(instance, "x-api"), "x-api");
    assert.equal(await chosenAs(instance, "auto"), "auto");
  });

  it("refuses a value that is not a choice with 400 and keeps the saved choice", async () => {
    await instance.send("PUT", PATH, { reader: "grok-bot" });

    assert.equal((await instance.send("PUT", PATH, { reader: "claude" })).status, 400);
    assert.equal((await instance.send("PUT", PATH, { reader: "grok-cli" })).status, 400);
    assert.equal((await instance.send("PUT", PATH, {})).status, 400);
    assert.equal((await instance.read("GET", PATH, XSettingsViewSchema)).reader, "grok-bot");
  });

  it("answers 403 to an agent token, for the read and for the change", async () => {
    const savedReader = (await instance.read("GET", PATH, XSettingsViewSchema)).reader;
    const reader = savedReader === "x-api" ? "auto" : "x-api";
    assert.equal((await instance.sendWithToken(token, "GET", PATH)).status, 403);
    assert.equal((await instance.sendWithToken(token, "PUT", PATH, { reader })).status, 403);
    assert.equal((await instance.read("GET", PATH, XSettingsViewSchema)).reader, savedReader);
  });
});

const seal = async (secretKey: string) => {
  const sealer = await sealedSecrets(secretKey);

  assert.ok(sealer !== null);

  return sealer.seal("synthetic-bearer-token", SEALED_AS.xApiToken);
};

const states = async (instance: Instance) => ({
  token: (await instance.read("GET", "/api/settings/x-api", XApiSettingsViewSchema)).token,
  api: (await instance.read("GET", PATH, XSettingsViewSchema)).api,
});

describe("the X API token is reported by whether the Instance can open it", () => {
  it("reads no-sealing-key without a sealing key, unreadable under another key and saved under its own", async () => {
    const bare = await Instance.start();
    const keyed = await Instance.start({ secretKey: SECRET_KEY });
    const insert = "insert into x_api_settings (id, sealed_token) values (1, ?)";

    try {
      await bare.setUp();
      await keyed.setUp();
      assert.deepEqual(await states(bare), { token: "no-sealing-key", api: "no-sealing-key" });

      bare.database.exec(insert, await seal("ab".repeat(32)));
      assert.deepEqual(await states(bare), { token: "no-sealing-key", api: "no-sealing-key" });

      assert.deepEqual(await states(keyed), { token: "none", api: "none" });
      keyed.database.exec(insert, await seal("ab".repeat(32)));
      assert.deepEqual(await states(keyed), { token: "unreadable", api: "unreadable" });
      keyed.database.exec("update x_api_settings set sealed_token = ?", await seal(SECRET_KEY));
      assert.deepEqual(await states(keyed), { token: "saved", api: "saved" });
    } finally {
      await bare.close();
      await keyed.close();
    }
  });
});
