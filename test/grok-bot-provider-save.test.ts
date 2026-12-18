import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import {
  AiSettingsViewSchema,
  VerifyResultSchema,
} from "../src/core/contract/ai-settings-contract.ts";
import { saveBot, AI_PATH, chooseGrokBot } from "./bot-task-fixtures.ts";
import { taskRows } from "./bot-task-rows.ts";
import { ADDRESS } from "./grok-bot-fixtures.ts";
import {
  revisionOf,
  storedSettings,
  unreadableBotKey,
  botIsProvider,
} from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { REFUSED_ADDRESS, saveProvider } from "./library-fixtures.ts";

const REFUSAL = z.object({ error: z.string(), code: z.string() });

describe("Grok Bot is selected as the Provider only when the Grok Bot settings can send, and then replaces the stored Provider", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveProvider(instance);
  });

  after(() => instance.close());

  it("answers 400 not-configured when no Grok Bot settings are saved, and changes nothing", async () => {
    const revisionBefore = revisionOf(instance);
    const stored = storedSettings(instance);

    const answer = await chooseGrokBot(instance);

    assert.equal(answer.status, 400);
    assert.equal(REFUSAL.parse(JSON.parse(answer.body)).code, "not-configured");
    assert.deepEqual(storedSettings(instance), stored);
    assert.equal(revisionOf(instance), revisionBefore);
  });

  it("answers 400 unreadable when the saved Grok Bot key cannot be opened, and changes nothing", async () => {
    unreadableBotKey(instance);

    const stored = storedSettings(instance);
    const revisionBefore = revisionOf(instance);
    const answer = await chooseGrokBot(instance);

    assert.equal(answer.status, 400);
    assert.equal(REFUSAL.parse(JSON.parse(answer.body)).code, "unreadable");
    assert.deepEqual(storedSettings(instance), stored);
    assert.equal(revisionOf(instance), revisionBefore);
  });

  it("answers 400 secret-missing when the Instance has no sealing key, and changes nothing", async () => {
    const bare = await Instance.start();

    try {
      await bare.setUp();
      bare.database.exec(
        "insert into grok_bot_settings (id, webhook_url, sealed_key, updated_at) values (1, ?, 'sealed', 1)",
        ADDRESS,
      );

      const answer = await chooseGrokBot(bare);

      assert.equal(answer.status, 400);
      assert.equal(REFUSAL.parse(JSON.parse(answer.body)).code, "secret-missing");
      assert.deepEqual(storedSettings(bare), []);
    } finally {
      await bare.close();
    }
  });

  it("stores Grok Bot as the one Provider row and counts a revision once the settings are usable, and lists the Provider", async () => {
    instance.database.exec("delete from grok_bot_settings");
    await saveBot(instance);

    const revisionBefore = revisionOf(instance);
    const answer = await chooseGrokBot(instance);
    const view = AiSettingsViewSchema.parse(JSON.parse(answer.body));

    assert.equal(answer.status, 200);
    assert.deepEqual(view.settings, { family: "bot", provider: "grok-bot" });
    assert.ok(view.providers.includes("grok-bot"));
    assert.deepEqual(storedSettings(instance), [
      { provider: "grok-bot", base_url: null, model: null, sealed_key: null },
    ]);
    assert.equal(revisionOf(instance), revisionBefore + 1);
    assert.deepEqual((await instance.read("GET", AI_PATH, AiSettingsViewSchema)).settings, {
      family: "bot",
      provider: "grok-bot",
    });
  });

  it("answers Verify with a refusal before any task row while Grok Bot is selected and its key cannot be opened, and does not run the stored Provider", async () => {
    unreadableBotKey(instance);

    const known = taskRows(instance).length;
    const answer = await instance.send("POST", "/api/settings/ai/verify");

    assert.deepEqual(VerifyResultSchema.parse(JSON.parse(answer.body)), {
      kind: "refused",
      reason: "secret-missing",
      status: null,
    });
    assert.equal(taskRows(instance).length, known);
  });

  it("stores the saved Provider in place of Grok Bot and lists it", async () => {
    instance.database.exec("delete from grok_bot_settings");
    await saveBot(instance);
    assert.equal((await chooseGrokBot(instance)).status, 200);

    await saveProvider(instance);

    const view = await instance.read("GET", AI_PATH, AiSettingsViewSchema);

    assert.equal(view.settings?.provider, "openai-compatible");
    assert.equal(botIsProvider(instance), false);
  });

  it("keeps no key of the earlier model Provider once Grok Bot has replaced it", async () => {
    instance.database.exec("delete from grok_bot_settings");
    await saveBot(instance);
    await saveProvider(instance);
    assert.equal((await chooseGrokBot(instance)).status, 200);

    const saved = await instance.send("PUT", AI_PATH, {
      provider: "openai-compatible",
      baseUrl: REFUSED_ADDRESS,
      model: "offline",
    });

    assert.equal(saved.status, 200, saved.body);
    assert.deepEqual(
      storedSettings(instance).map(({ sealed_key: key }) => key),
      [null],
    );
  });
});
