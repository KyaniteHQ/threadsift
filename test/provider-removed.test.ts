import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { fakeAnswer } from "../tools/sample-instance/fake-claude.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { digestMarker, generationOf, storedSettings } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const POST = "1000000000000001000";

const STORED = {
  "openai-compatible": ["http://127.0.0.1:9/v1", null],
  openrouter: ["https://openrouter.ai/api/v1", "v2.sealed.key"],
  "workers-ai": [null, null],
} as const;

let model: Listening;
let instance: Instance;

beforeEach(async () => {
  model = await fakeModel(() => fakeAnswer({ ...DIGEST, keptComments: [] }));
  instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });
  await instance.setUp();
});

afterEach(async () => {
  await instance.close();
  await model.stop();
});

const chosen = async () =>
  (await instance.read("GET", "/api/settings/ai", AiSettingsViewSchema)).settings;

describe.each(Object.entries(STORED))("a stored choice of %s", (provider, [address, key]) => {
  it("reads as no AI chosen, ends the Digest it had queued, and gives way to a new choice", async () => {
    const { exec, rowCount } = instance.database;
    const itemId = await pastedThread(instance, POST);

    await instance.settledItem(itemId);
    exec(
      "insert into settings (id, provider, base_url, model, sealed_key) values (1, ?, ?, 'old/model', ?)",
      provider,
      address,
      key,
    );
    const job = await openJobOfKind(instance, {
      kind: "digest",
      itemId,
      attemptGeneration: generationOf(instance, itemId),
    });

    await executeClaimed(instance.core, job);

    expect(await chosen()).toBeNull();
    expect(rowCount("jobs", "state <> 'done'")).toBe(0);
    expect(digestMarker(instance, itemId)).toBe("provider-unset");

    await saveProvider(instance);
    await until(
      "the Digest of the new choice",
      () => rowCount("digests", "item_id = ?", itemId),
      (count) => count === 1,
    );

    expect(await chosen()).toMatchObject({ provider: "claude-code" });
    expect(storedSettings(instance)).toEqual([
      { provider: "claude-code", base_url: null, model: null, sealed_key: null },
    ]);
  });
});
