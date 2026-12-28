import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { THREAD_CONTENT_BYTES } from "../src/core/contract/limits.ts";
import { SEALED_AS } from "../src/core/kernel/sealed-secret.ts";
import {
  countRefusal,
  confirmAccount,
  resetAtOf,
} from "../src/features/reddit/core/reddit-account-states.ts";
import { verifyRedditAccount } from "../src/features/reddit/core/reddit-account.ts";
import type { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { SESSION, account, accountInstance, connect } from "./reddit-account-fixtures.ts";

const ME = "https://www.reddit.com/api/me.json";
const DEADLINE_MS = 10_000;
const SIGNED_IN = JSON.stringify({ kind: "t2", data: { name: "reader" } });

describe("answers of Reddit decide whether the saved session stays in use", () => {
  let instance: Instance;
  let reddit: Awaited<ReturnType<typeof outsideServer>>;
  let answer: () => Promise<Response> | Response;

  beforeAll(async () => {
    reddit = await outsideServer(() => answer());
  });

  beforeEach(async () => {
    reddit.asked.length = 0;
    instance = await accountInstance();
    await connect(instance, SESSION);
  });

  afterEach(() => instance.close());
  afterAll(() => reddit.stop());

  const verified = () =>
    verifyRedditAccount(
      { ...instance.core, network: reddit.network },
      AbortSignal.timeout(DEADLINE_MS),
    );

  const saved = () => {
    const [row] = account(instance);

    assert.ok(row !== undefined);

    return row;
  };

  it("sends the session to Reddit and keeps it when Reddit names the user", async () => {
    answer = () => new Response(SIGNED_IN.padEnd(THREAD_CONTENT_BYTES));

    assert.equal(await verified(), "ok");
    assert.deepEqual(reddit.asked, [
      { url: ME, authorization: null, cookie: `reddit_session=${SESSION}` },
    ]);
    assert.equal(saved().state, "connected");
  });

  it("ends the session when Reddit answers as to a visitor", async () => {
    answer = () => new Response("{}");

    assert.equal(await verified(), "logged-out");
    assert.equal(saved().state, "expired");
  });

  it("keeps the session after a refusal, a page, and an answer that is too long to read whole", async () => {
    for (const unclear of [
      () => new Response(null, { status: 403 }),
      () => new Response("<!doctype html><title>Down for maintenance</title>"),
      () => new Response("{}".padEnd(THREAD_CONTENT_BYTES + 1)),
    ]) {
      answer = unclear;
      assert.equal(await verified(), "blocked");
      assert.equal(saved().state, "connected");
    }
  });

  it.each([
    ["end", () => new Response("{}")],
    ["limit", () => new Response(null, { status: 429, headers: { "retry-after": "600" } })],
  ])(
    "does not put the %s of a session on the one saved while Reddit was answering",
    async (_what, late) => {
      answer = async () => {
        await connect(instance, "a-newer-session");

        return late();
      };

      await verified();
      assert.equal(
        await instance.core.secrets?.open(saved().sealed_session ?? "", SEALED_AS.redditSession),
        "a-newer-session",
      );
      assert.deepEqual([saved().state, saved().limited_until], ["connected", null]);
    },
  );

  it("ends the session at the third refused thread, and counts no thread twice", async () => {
    const session = { sealedSession: saved().sealed_session };
    const refused = (thread: string, startedAt = Date.now()) =>
      countRefusal(instance.core, session, { thread, startedAt }, Date.now());

    assert.deepEqual(
      [await refused("a"), await refused("a"), await refused("b")],
      ["counted", "counted", "counted"],
    );
    assert.deepEqual([saved().refused_count, saved().state], [2, "connected"]);
    assert.equal(await refused("c"), "expired");
    assert.equal(saved().state, "expired");
  });

  it("ignores a refusal of a request sent before the session last worked", async () => {
    const session = { sealedSession: saved().sealed_session };
    const sentAt = Date.now();

    await confirmAccount(instance.core.db, session, { startedAt: sentAt }, sentAt + 1);
    assert.equal(
      await countRefusal(instance.core, session, { thread: "a", startedAt: sentAt }, sentAt + 2),
      "ignored",
    );
    assert.equal(saved().refused_count, 0);
  });

  it("does not ask again at once when Reddit names a reset of 0 seconds", () => {
    assert.equal(resetAtOf("0", 1000), resetAtOf(null, 1000));
    assert.equal(resetAtOf("5", 1000), 6000);
  });
});
