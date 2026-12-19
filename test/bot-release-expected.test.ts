import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { BotUpdateViewSchema, releaseNumber } from "../src/core/contract/bot-install-contract.ts";
import { Instance } from "./instance.ts";

const BotRow = z.object({
  expected_release: z.number().nullable(),
  version: z.string().nullable(),
});

const botRows = (instance: Instance) =>
  instance.database.rows(BotRow, "select expected_release, version from threadsift_bot");

async function expectedByThisBuild(instance: Instance): Promise<number> {
  const view = await instance.send("GET", "/api/settings/bot-update");

  assert.equal(view.status, 200, view.body);

  return releaseNumber(BotUpdateViewSchema.parse(JSON.parse(view.body)).expected);
}

describe("the release check keeps the newest bot release any build expected on the bot's row", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("records the release this build expects before any bot has reported", async () => {
    await instance.tick();

    assert.deepEqual(botRows(instance), [
      { expected_release: await expectedByThisBuild(instance), version: null },
    ]);
  });

  it("raises an older record to this build's release and keeps a newer one", async () => {
    const release = await expectedByThisBuild(instance);

    instance.database.exec("update threadsift_bot set expected_release = ?", release - 1);
    await instance.tick();

    assert.deepEqual(botRows(instance), [{ expected_release: release, version: null }]);

    instance.database.exec("update threadsift_bot set expected_release = ?", release + 1);
    await instance.tick();

    assert.deepEqual(botRows(instance), [{ expected_release: release + 1, version: null }]);
  });
});
