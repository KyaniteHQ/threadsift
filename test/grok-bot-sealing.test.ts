import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  GrokBotSaveResponseSchema,
  GrokBotTestSchema,
  GrokBotViewSchema,
} from "../src/core/contract/grok-bot-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { ADDRESS, KEY, NEW_KEY, PATH, saved, tested, view } from "./grok-bot-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";

describe("an Instance with no sealing key, and a row sealed under another key", () => {
  let bare: Instance;
  let other: Instance;

  before(async () => {
    bare = await Instance.start();
    await bare.setUp();
    other = await Instance.start({ secretKey: SECRET_KEY });
    await other.setUp();
    await other.send("PUT", PATH, { webhookUrl: ADDRESS, key: KEY });
  });

  after(async () => {
    await bare.close();
    await other.close();
  });

  it("reads `no-sealing-key`, refuses Save with `secret-missing`, and tests `secret-missing`", async () => {
    assert.deepEqual(await view(bare), {
      configured: false,
      webhookUrl: null,
      key: "no-sealing-key",
    });
    assert.deepEqual(
      await bare.read("PUT", PATH, GrokBotSaveResponseSchema, { webhookUrl: ADDRESS, key: KEY }),
      { kind: "refused", reason: "secret-missing" },
    );
    assert.equal(await tested(bare), "secret-missing");
    assert.deepEqual(saved(bare), []);
  });

  it("reads `unreadable` when the row was sealed under another key, tests `unreadable`, and takes a new key", async () => {
    const [row] = saved(other);

    assert.ok(row !== undefined);

    const foreign = await Instance.start({ secretKey: "cd".repeat(32) });

    try {
      await foreign.setUp();
      foreign.database.exec(
        "insert into grok_bot_settings (id, webhook_url, sealed_key, updated_at) values (1, ?, ?, 1)",
        ADDRESS,
        row.sealed_key,
      );

      assert.deepEqual(await view(foreign), {
        configured: true,
        webhookUrl: ADDRESS,
        key: "unreadable",
      });
      assert.equal(await tested(foreign), "unreadable");
      assert.equal((await foreign.send("PUT", PATH, { webhookUrl: ADDRESS })).status, 400);
      assert.deepEqual(
        await foreign.read("PUT", PATH, GrokBotViewSchema, { webhookUrl: ADDRESS, key: NEW_KEY }),
        {
          configured: true,
          webhookUrl: ADDRESS,
          key: "saved",
        },
      );
    } finally {
      await foreign.close();
    }
  });
});

describe("Test sends nothing when there is nothing to send to", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("answers `not-configured` when nothing is saved", async () => {
    assert.equal(await tested(instance), "not-configured");
  });

  it("answers `refused` for each saved address the rule now refuses, inside HTTP 200 and with nothing sent", async () => {
    await instance.send("PUT", PATH, { webhookUrl: ADDRESS, key: KEY });

    const sealer = await sealedSecrets(SECRET_KEY);

    assert.ok(sealer !== null);

    await inOrder(
      [
        "http://example.com/hook",
        "https://127.0.0.1/hook",
        "https://[::1]/hook",
        "https://10.0.0.5/hook",
        "https://bot.localhost/hook",
        "https://example.com/hook?key=1",
        "https://example.com/hook?",
        "https://example.com/hook#",
        "https://user:pass@example.com/hook",
      ],
      async (address) => {
        instance.database.exec(
          "update grok_bot_settings set webhook_url = ?, sealed_key = ?",
          address,
          await sealer.seal(KEY, SEALED_AS.grokBotKey, address),
        );

        const answer = await instance.send("POST", `${PATH}/test`);

        assert.equal(answer.status, 200, address);
        assert.equal(GrokBotTestSchema.parse(JSON.parse(answer.body)).result, "refused", address);
      },
    );
  });
});
