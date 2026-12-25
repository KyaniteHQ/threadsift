import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { BOT_TASK_KINDS } from "../src/core/compose/bot-kinds.ts";
import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  BOT_RELEASE_PREFIX,
  BotUpdateViewSchema,
  releaseNumber,
} from "../src/core/contract/bot-install-contract.ts";
import { wakeBotForRelease } from "../src/features/ai/core/bot-release-wake.ts";
import { botInstance } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";

const MANIFEST = readFileSync(join(import.meta.dirname, "..", "bot", "RELEASE.sha256"), "utf8");

describe("a bot that runs an older release is woken once when the expected release can be read", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;
  let manifest: string;
  let expected: number;

  beforeAll(async () => {
    outside = await outsideServer((url) =>
      url.endsWith("/RELEASE.sha256")
        ? new Response(manifest)
        : new Response(null, { status: 200 }),
    );
  });

  beforeEach(async () => {
    outside.asked.length = 0;
    manifest = MANIFEST;
    instance = await botInstance();
    expected = releaseNumber(
      (await instance.read("GET", "/api/settings/bot-update", BotUpdateViewSchema)).expected,
    );
  });

  afterEach(() => instance.close());
  afterAll(() => outside.stop());

  const reported = async (release: number) => {
    const { value } = await instance.read(
      "POST",
      "/api/settings/bot-token",
      CreatedTokenResponseSchema,
      { read: false },
    );
    const tag = `${BOT_RELEASE_PREFIX}${String(release)}`;
    const answer = await instance.sendWithToken(value, "PUT", "/api/bot/install", {
      version: tag,
      skill: tag,
      refused: null,
    });

    assert.equal(answer.status, 200, answer.body);
  };

  const wake = () =>
    wakeBotForRelease({ ...instance.core, network: outside.network }, BOT_TASK_KINDS.sample);

  const wakes = () =>
    outside.asked.filter(({ url }) => url.includes("/automations/webhook/")).length;

  it("sends one wake, and none again at the next check", async () => {
    await reported(expected - 1);
    await wake();
    assert.equal(wakes(), 1);

    await wake();
    assert.equal(wakes(), 1);
  });

  it("sends nothing to a bot that already runs the expected release", async () => {
    await reported(expected);
    await wake();

    assert.deepEqual(outside.asked, []);
  });

  it("sends no wake while the published release does not match its hash", async () => {
    manifest = `${MANIFEST}\n`;
    await reported(expected - 1);
    await wake();

    assert.equal(outside.asked.length, 1);
    assert.equal(wakes(), 0);
  });
});
