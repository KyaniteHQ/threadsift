import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { saveBot, AI_PATH, chooseGrokBot } from "./bot-task-fixtures.ts";
import { revisionOf, storedSettings } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { REFUSED_ADDRESS, saveProvider } from "./library-fixtures.ts";

describe("Grok Bot is selected as the Provider only when the Grok Bot settings can send, and then replaces the stored Provider", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveProvider(instance);
  });

  afterAll(() => instance.close());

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
