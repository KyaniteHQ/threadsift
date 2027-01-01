import assert from "node:assert/strict";

import { it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { XApiSettingsViewSchema } from "../src/core/contract/x-api-contract.ts";
import { fakeAnswer } from "../tools/sample-instance/fake-claude.ts";
import { atClock } from "./clock-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobLoopIdle, saveProvider } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";
import { JOB, checkedByX, removalOf, savedPost, xAnswering } from "./x-check-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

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

it.each([
  ["a reply that the agent read", 1, undefined],
  ["a reply that the agent never got", 5, 3],
])(
  "the Daily check removes %s, and the Digest counts read comments only when all are here",
  async (_, place, read) => {
    const model = await fakeModel(() =>
      fakeAnswer({ ...DIGEST, language: "en", fromComments: [] }),
    );
    const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });

    onTestFinished(async () => {
      await instance.close();
      await model.stop();
    });
    await instance.setUp();
    await xAnswering({ onTestFinished }, instance, { removed: [replyOf(STAYS, place)] });
    await saveProvider(instance);

    const id = await readerOf(() => instance).paste(STAYS, { content: threadOf(STAYS) });
    const seen = async () => {
      await jobLoopIdle(instance);

      const { digest, comments } = await instance.detail(id);

      return [digest?.commentsRead, comments.received];
    };
    const start = Date.now();

    assert.deepEqual(await seen(), [3, 6]);

    for (const minutes of [0, 1]) {
      await atClock(
        () => start + minutes * MINUTE_MS,
        () => instance.tick(),
      );
    }

    assert.deepEqual(await seen(), [read, 5]);
  },
);
