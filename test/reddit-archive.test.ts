import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { SECOND_MS } from "../src/core/contract/time-units.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { archivedThread } from "../src/features/reddit/core/archive-fill.ts";
import { Instance } from "./instance.ts";
import { REDDIT_THREAD, paste } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const [POSTS, COMMENTS] = REDDIT_THREAD.map(({ data }) => data.children);
const MANY_COMMENTS = Array.from({ length: 1200 }, (_, at) =>
  (COMMENTS ?? []).map(({ kind, data }) => ({ kind, data: { ...data, id: `c${String(at + 1)}` } })),
).flat();
const REF = { postId: "q1", commentId: undefined, community: "science" };

const READ_MS = 5000;

const POST_PATH = "/api/posts/ids";
const TREE_PATH = "/api/comments/tree";

describe("a Reddit thread read from the archive", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;
  let itemId: number;
  let posts: ReadonlyArray<unknown>;
  let refused = false;
  let bothAsked: PromiseWithResolvers<void>;

  const read = () =>
    archivedThread(
      { db: instance.core.db, network: outside.network },
      itemId,
      REF,
      AbortSignal.timeout(READ_MS),
    );

  const paths = () => outside.asked.map(({ url }) => new URL(url).pathname).toSorted();

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "without-a-thread", { title: "No thread" });
    outside = await outsideServer(async (url) => {
      if (refused && new URL(url).pathname === POST_PATH) {
        return new Response(null, { status: 500 });
      }

      if (outside.asked.length === 2 && !refused) bothAsked.resolve();

      await bothAsked.promise;

      const { pathname, searchParams } = new URL(url);
      const limit = Number(searchParams.get("limit"));

      return Response.json({
        data: pathname === POST_PATH ? posts.map((post) => post) : MANY_COMMENTS.slice(0, limit),
      });
    });
  });

  afterAll(async () => {
    await instance.close();
    await outside.stop();
  });

  beforeEach(() => {
    outside.asked.length = 0;
    bothAsked = Promise.withResolvers();
    posts = POSTS?.map(({ data }) => data) ?? [];
  });

  it("asks for the post and its comments at the same time, and puts them together", async () => {
    const thread = await read();

    assert.deepEqual(paths(), [TREE_PATH, POST_PATH]);
    assert.equal(thread?.title, "A thread");
    assert.deepEqual(
      thread.nodes.map(({ id }) => id),
      MANY_COMMENTS.map(({ data }) => data.id),
    );
  });

  it("asks once more after the few seconds that the archive names", async () => {
    const asked: Array<string> = [];
    const answerOf = (pathname: string) =>
      asked.filter((each) => each === pathname).length === 1
        ? new Response(null, { status: 429, headers: { "x-ratelimit-reset": "9" } })
        : Response.json({ data: pathname === POST_PATH ? posts : (COMMENTS ?? []) });
    const network: Network = {
      ...outside.network,
      get: (url) => {
        const { pathname } = new URL(url);

        asked.push(pathname);

        return Promise.resolve(networkResponseOf(wireResponseOf(answerOf(pathname))));
      },
    };
    const threads: Array<ReturnType<typeof archivedThread>> = [];

    await withSteppedClock(async (step) => {
      threads.push(
        archivedThread(
          { db: instance.core.db, network },
          itemId,
          REF,
          new AbortController().signal,
        ),
      );

      for (let seconds = 0; seconds < 60 && asked.length < 4; seconds += 1) {
        await setImmediate();
        await step(SECOND_MS);
      }
    });

    const [thread] = await Promise.all(threads);

    assert.equal(thread?.title, "A thread");
    assert.deepEqual(asked.toSorted(), [TREE_PATH, TREE_PATH, POST_PATH, POST_PATH]);
  });

  it("answers nothing when the archive does not hold the post", async () => {
    posts = [];
    assert.equal(await read(), null);
  });

  it("does not wait for the comments when the archive refuses the post", async () => {
    refused = true;

    try {
      const started = performance.now();

      assert.equal(await read(), null);
      assert.ok(performance.now() - started < READ_MS / 2);
    } finally {
      refused = false;
      bothAsked.resolve();
    }
  });

  it("asks nothing for an Item whose thread the library holds", async () => {
    const held = await paste(instance, "with-a-thread", {
      title: "Thread",
      url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
      content: JSON.stringify(REDDIT_THREAD),
    });

    outside.asked.length = 0;
    assert.equal(
      await archivedThread(
        { db: instance.core.db, network: outside.network },
        held,
        REF,
        AbortSignal.timeout(READ_MS),
      ),
      null,
    );
    assert.deepEqual(outside.asked, []);
  });

  it("asks nothing when the setting is off", async () => {
    const off = await instance.send("PUT", "/api/settings/reddit", { archiveFill: false });

    assert.equal(off.status, 200, off.body);
    assert.equal(await read(), null);
    assert.deepEqual(outside.asked, []);
  });
});
