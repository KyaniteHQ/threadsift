import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { basename, dirname } from "node:path";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { GrokBotSaveResponseSchema, KEY_NEEDED } from "../src/core/contract/grok-bot-contract.ts";
import { ADDRESS, KEY, OTHER_ADDRESS, PATH, saved } from "./grok-bot-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

describe("Save seals the key, never returns it, and asks for a new key with a new address", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("stores the address and a sealed key, and answers a view that holds no key", async () => {
    const answer = await instance.send("PUT", PATH, { webhookUrl: ADDRESS, key: KEY });
    const [row] = saved(instance);

    assert.equal(answer.status, 200);
    assert.deepEqual(GrokBotSaveResponseSchema.parse(JSON.parse(answer.body)), {
      configured: true,
      webhookUrl: ADDRESS,
      key: "saved",
    });
    assert.ok(!answer.body.includes(KEY));
    assert.equal(row?.webhook_url, ADDRESS);
    assert.ok(row !== undefined && row.sealed_key !== KEY && row.sealed_key.startsWith("v2."));
  });

  it("holds the key in no database file and in no read of the view", async () => {
    const main = await readFile(instance.databaseFile);
    const names = await readdir(dirname(instance.databaseFile));
    const walName = `${basename(instance.databaseFile)}-wal`;

    const wal = names.includes(walName)
      ? await readFile(`${instance.databaseFile}-wal`)
      : Buffer.alloc(0);

    assert.ok(main.length > 0);
    assert.ok(!main.includes(KEY) && !wal.includes(KEY));
    assert.ok(!(await instance.send("GET", PATH)).body.includes(KEY));
  });

  it("answers 400 with a reason of its own for a new address with no key, a bad address and a bad key", async () => {
    const noKey = await instance.send("PUT", PATH, { webhookUrl: OTHER_ADDRESS });

    const badAddress = await instance.send("PUT", PATH, {
      webhookUrl: "http://example.com/hook",
      key: KEY,
    });

    const badKey = await instance.send("PUT", PATH, { webhookUrl: ADDRESS, key: "has a space" });

    const tooLong = await instance.send("PUT", PATH, {
      webhookUrl: ADDRESS,
      key: "k".repeat(4097),
    });

    assert.deepEqual(
      [noKey, badAddress, badKey, tooLong].map(({ status }) => status),
      [400, 400, 400, 400],
    );
    assert.equal(noKey.body, JSON.stringify({ error: KEY_NEEDED }));

    const reasons = [noKey, badAddress, badKey, tooLong].map(
      ({ body }) => z.object({ error: z.string() }).parse(JSON.parse(body)).error,
    );

    assert.equal(new Set(reasons).size, 4);
    assert.ok(reasons.every((reason) => !reason.includes("has a space")));
    assert.deepEqual(
      saved(instance).map((row) => row.webhook_url),
      [ADDRESS],
    );
  });
});

describe("the address and key rules apply to every Save", () => {
  let instance: Instance;

  const save = (webhookUrl: string, key: string) => instance.send("PUT", PATH, { webhookUrl, key });

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("answers 400 and keeps the saved row for an address that is not public https with no credentials, query or fragment", async () => {
    await save(ADDRESS, KEY);

    const [stored] = saved(instance);

    const addresses = [
      "http://example.com/hook",
      "ftp://example.com/hook",
      "not an address",
      "https://127.0.0.1/hook",
      "https://192.168.1.4/hook",
      "https://[::1]/hook",
      "https://bot.localhost/hook",
      "https://example.com/hook?key=1",
      "https://example.com/hook?",
      "https://example.com/hook#part",
      "https://example.com/hook#",
      "https://user:pass@example.com/hook",
    ];

    const answers = await Promise.all(addresses.map((address) => save(address, KEY)));

    assert.deepEqual(
      answers.map(({ status }) => status),
      addresses.map(() => 400),
    );
    assert.deepEqual(saved(instance), [stored]);
  });
});

describe("the Grok Bot key is for the owner only and is never stored unsealed", () => {
  it("answers 403 to an agent token on all four routes", async () => {
    const owner = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await owner.setUp();

      const { value } = await owner.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
        name: "grok-bot-access",
      });
      const calls = [
        ["GET", PATH],
        ["PUT", PATH],
        ["DELETE", PATH],
        ["POST", `${PATH}/test`],
      ] as const;
      const statuses = await Promise.all(
        calls.map(
          async ([method, path]) => (await owner.sendWithToken(value, method, path)).status,
        ),
      );

      assert.deepEqual(statuses, [403, 403, 403, 403]);
    } finally {
      await owner.close();
    }
  });

  it("refuses Save and stores nothing on an Instance with no sealing key", async () => {
    const bare = await Instance.start();

    try {
      await bare.setUp();
      assert.deepEqual(
        await bare.read("PUT", PATH, GrokBotSaveResponseSchema, { webhookUrl: ADDRESS, key: KEY }),
        { kind: "refused", reason: "secret-missing" },
      );
      assert.deepEqual(saved(bare), []);
    } finally {
      await bare.close();
    }
  });
});
