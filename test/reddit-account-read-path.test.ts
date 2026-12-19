import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Instance } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";
import { PATH, SESSION, accountInstance, connect, view } from "./reddit-account-fixtures.ts";

describe("the Reddit account view names how a Reddit link gets its thread", () => {
  let instance: Instance;

  before(async () => {
    instance = await accountInstance();
  });

  after(() => instance.close());

  const archiveFill = async (on: boolean) => {
    const saved = await instance.send("PUT", "/api/settings/reddit", { archiveFill: on });

    assert.equal(saved.status, 200);
  };

  it("says archive or link-only, by the archive fill, while the account is not used", async () => {
    assert.deepEqual(await view(instance), { state: "none", readPath: "archive" });

    await archiveFill(false);
    assert.deepEqual(await view(instance), { state: "none", readPath: "link-only" });

    await connect(instance, SESSION);
    instance.database.exec("update reddit_account set state = 'expired'");
    assert.deepEqual(await view(instance), { state: "expired", readPath: "link-only" });

    await archiveFill(true);
    assert.deepEqual(await view(instance), { state: "expired", readPath: "archive" });
  });

  it("says account for a connected account, with the archive fill on or off", async () => {
    await archiveFill(false);
    assert.deepEqual(await connect(instance, SESSION), { state: "connected", readPath: "account" });

    await archiveFill(true);
    assert.deepEqual(await view(instance), { state: "connected", readPath: "account" });
  });

  it("answers an agent token's read with the same read path", async () => {
    const { value } = await createAgentToken(instance, "path reader", ["read"]);

    await archiveFill(false);
    await instance.send("DELETE", PATH);

    const read = await instance.sendWithToken(value, "GET", "/api/reddit-account");

    assert.deepEqual(JSON.parse(read.body), {
      state: "none",
      readPath: "link-only",
      secretReady: true,
    });
  });
});
