import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import {
  BOT_RELEASE_PREFIX,
  BotUpdateViewSchema,
  releaseNumber,
} from "../src/core/contract/bot-install-contract.ts";
import type { BotState } from "../src/core/contract/bot-install-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const UPDATE_PATH = "/api/settings/bot-update";
const REPORT_PATH = "/api/bot/install";

const updateView = (instance: Instance) => instance.read("GET", UPDATE_PATH, BotUpdateViewSchema);

const recorded = (instance: Instance) =>
  instance.database.count("select coalesce(max(expected_release), 0) as n from threadsift_bot");

async function botToken(instance: Instance): Promise<string> {
  const created = await instance.read(
    "POST",
    "/api/settings/bot-token",
    CreatedTokenResponseSchema,
    { read: false },
  );

  return created.value;
}

describe("Settings shows what the bot last reported about its install", () => {
  let instance: Instance;
  let token: string;
  let expected: string;
  let older: string;
  let newer: string;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    ({ expected } = await updateView(instance));
    older = `${BOT_RELEASE_PREFIX}${String(releaseNumber(expected) - 1)}`;
    newer = `${BOT_RELEASE_PREFIX}${String(releaseNumber(expected) + 1)}`;
    token = await botToken(instance);
  });

  afterAll(() => instance.close());

  it("starts as unreported", async () => {
    assert.deepEqual((await updateView(instance)).bot, { state: "unreported" });
  });

  it("tells the six reports apart", async () => {
    const reports: ReadonlyArray<
      readonly [BotState["state"], { version: string; skill: string; refused: string | null }]
    > = [
      ["current", { version: expected, skill: expected, refused: null }],
      ["skill-waits", { version: expected, skill: older, refused: null }],
      ["waits", { version: older, skill: older, refused: null }],
      ["waits", { version: older, skill: older, refused: older }],
      ["refused", { version: older, skill: older, refused: expected }],
      ["ahead", { version: newer, skill: newer, refused: null }],
    ];
    const seen: Array<BotState> = [];
    const startedAt = Date.now();

    for (const [, report] of reports) {
      const answer = await instance.sendWithToken(token, "PUT", REPORT_PATH, report);

      assert.equal(answer.status, 200, answer.body);

      const { bot } = await updateView(instance);

      assert.ok(bot.state !== "unreported");
      assert.ok(bot.reportedAt >= startedAt && bot.reportedAt <= Date.now());
      seen.push({ ...bot, reportedAt: 0 });
    }

    assert.deepEqual(
      seen,
      reports.map(([state, { version, skill }]) =>
        state === "skill-waits"
          ? { state, version, reportedAt: 0, skill }
          : { state, version, reportedAt: 0 },
      ),
    );
  });

  it("compares releases as numbers, so bot-v9 is older than a release with two digits", async () => {
    const report = { version: "bot-v9", skill: "bot-v9", refused: null };

    assert.ok(releaseNumber(expected) > 9);
    assert.equal((await instance.sendWithToken(token, "PUT", REPORT_PATH, report)).status, 200);
    assert.equal((await updateView(instance)).bot.state, "waits");
  });

  it("takes no report from the token that a newer bot token replaced", async () => {
    const replaced = token;

    token = await botToken(instance);

    const report = { version: expected, skill: expected, refused: null };

    assert.equal((await instance.sendWithToken(replaced, "PUT", REPORT_PATH, report)).status, 403);
    assert.equal((await instance.sendWithToken(token, "PUT", REPORT_PATH, report)).status, 200);
  });
});

describe("the scheduled check of the bot release", () => {
  it("records the release this build expects, and never goes back from a newer one", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();

      const release = releaseNumber((await updateView(instance)).expected);

      await instance.tick();
      assert.equal(recorded(instance), release);

      instance.database.exec("update threadsift_bot set expected_release = ?", release + 1);
      await instance.tick();
      assert.equal(recorded(instance), release + 1);
    } finally {
      await instance.close();
    }
  });
});
