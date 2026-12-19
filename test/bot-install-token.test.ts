import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  CreatedTokenResponseSchema,
  TokenListResponseSchema,
} from "../src/core/contract/access-wire.ts";
import { BOT_TOKEN_NAME } from "../src/core/contract/bot-install-contract.ts";
import { Instance } from "./instance.ts";

describe("the token list says which token the Threadsift bot reports its install with", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  const botInstall = async () => {
    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);

    return tokens.toReversed().map(({ name, botInstall: bound }) => [name, bound]);
  };

  const bot = async (read: boolean) =>
    (await instance.read("POST", "/api/settings/bot-token", CreatedTokenResponseSchema, { read }))
      .token;

  it("marks no token before Bot setup made one, and not a token of the same name made in Settings", async () => {
    await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: BOT_TOKEN_NAME,
    });

    assert.deepEqual(await botInstall(), [[BOT_TOKEN_NAME, false]]);
  });

  it("marks the newest token Bot setup made, and the one it answers with", async () => {
    const first = await bot(false);

    assert.equal(first.botInstall, true);
    assert.deepEqual(await botInstall(), [
      [BOT_TOKEN_NAME, false],
      [BOT_TOKEN_NAME, true],
    ]);

    const second = await bot(true);

    assert.equal(second.botInstall, true);
    assert.deepEqual(await botInstall(), [
      [BOT_TOKEN_NAME, false],
      [BOT_TOKEN_NAME, false],
      [BOT_TOKEN_NAME, true],
    ]);
  });

  it("marks no token once the marked one is revoked", async () => {
    const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);
    const marked = tokens.find(({ botInstall: bound }) => bound);

    assert.ok(marked !== undefined);
    assert.equal((await instance.send("DELETE", `/api/tokens/${String(marked.id)}`)).status, 204);
    assert.ok((await botInstall()).every(([, bound]) => bound === false));
  });
});
