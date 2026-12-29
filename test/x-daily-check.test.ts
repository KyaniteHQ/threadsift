import assert from "node:assert/strict";

import { it } from "vitest";
import type { TestContext } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { XApiSettingsViewSchema } from "../src/core/contract/x-api-contract.ts";
import { atClock } from "./clock-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { JOB, checkedByX, removalOf, savedPost } from "./x-check-fixtures.ts";

const GONE = "1000000000000000801";

const STAYS = "1000000000000000802";

async function foreignServer(t: TestContext) {
  const asked: Array<string> = [];
  const server = await listening((request: Request) => {
    asked.push(request.url);

    return new Response([GONE, STAYS].map((id) => removalOf(id)).join("\n"));
  });

  t.onTestFinished(() => server.stop());

  return { origin: server.url, asked };
}

async function dailyCheck(
  t: TestContext,
  origins: Readonly<{ uploadOrigin?: string; downloadOrigin?: string }> = {},
) {
  const { instance, sent, uploaded } = await checkedByX(t, { removed: [GONE], ...origins });
  const gone = await savedPost(instance, GONE);
  const stays = await savedPost(instance, STAYS);
  const start = Date.now();

  return {
    sent,
    uploaded,
    texts: () =>
      Promise.all([gone, stays].map(async (id) => (await instance.detail(id)).postText !== null)),
    checkedAfter: async (minutes: number) => {
      await atClock(
        () => start + minutes * MINUTE_MS,
        () => instance.tick(),
      );

      const { check } = await instance.read("GET", "/api/settings/x-api", XApiSettingsViewSchema);
      const { state, reason, removed } = check.scheduled;

      return [state, reason, removed];
    },
  };
}

it("the Daily check sends X the saved posts and removes here the one that is gone there", async (t) => {
  const x = await dailyCheck(t);

  assert.deepEqual(await x.checkedAfter(0), ["running", null, 0]);
  assert.deepEqual(x.uploaded(), [GONE, STAYS]);
  assert.deepEqual(await x.texts(), [true, true]);
  assert.deepEqual(await x.checkedAfter(1), ["done", null, 1]);
  assert.deepEqual(await x.texts(), [false, true]);
});

it("the Daily check sends no post id to an upload address outside X, and ends the job at X", async (t) => {
  const foreign = await foreignServer(t);
  const x = await dailyCheck(t, { uploadOrigin: foreign.origin });

  assert.deepEqual(await x.checkedAfter(0), ["failed", "upload-refused", 0]);
  assert.deepEqual(foreign.asked, []);
  assert.equal(x.uploaded(), null);
  assert.ok(x.sent.includes(`DELETE /2/compliance/jobs/${JOB}`));
});

it("the Daily check takes no removal from a download address outside X", async (t) => {
  const foreign = await foreignServer(t);
  const x = await dailyCheck(t, { downloadOrigin: foreign.origin });

  assert.deepEqual(await x.checkedAfter(0), ["running", null, 0]);
  assert.deepEqual(await x.checkedAfter(1), ["failed", "download-failed", 0]);
  assert.deepEqual(foreign.asked, []);
  assert.deepEqual(await x.texts(), [true, true]);
});
