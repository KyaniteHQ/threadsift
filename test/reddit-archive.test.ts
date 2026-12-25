import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { archivedThread } from "../src/features/reddit/core/archive-fill.ts";
import { Instance } from "./instance.ts";
import { REDDIT_THREAD, paste } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const [POSTS, COMMENTS] = REDDIT_THREAD.map(({ data }) => data.children);
const REF = { postId: "q1", commentId: undefined, community: "science" };

const POST_PATH = "/api/posts/ids";
const TREE_PATH = "/api/comments/tree";

describe("a Reddit thread read from the archive", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;
  let itemId: number;
  let posts: ReadonlyArray<unknown>;
  let bothAsked: PromiseWithResolvers<void>;

  const read = () =>
    archivedThread(
      { db: instance.core.db, network: outside.network },
      itemId,
      REF,
      AbortSignal.timeout(5000),
    );

  const paths = () => outside.asked.map(({ url }) => new URL(url).pathname).toSorted();

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "without-a-thread", { title: "No thread" });
    outside = await outsideServer(async (url) => {
      if (outside.asked.length === 2) bothAsked.resolve();

      await bothAsked.promise;

      return Response.json({
        data: new URL(url).pathname === POST_PATH ? posts.map((post) => post) : COMMENTS,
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
      ["c1"],
    );
  });

  it("answers nothing when the archive does not hold the post", async () => {
    posts = [];
    assert.equal(await read(), null);
  });

  it("asks nothing when the setting is off", async () => {
    const off = await instance.send("PUT", "/api/settings/reddit", { archiveFill: false });

    assert.equal(off.status, 200, off.body);
    assert.equal(await read(), null);
    assert.deepEqual(outside.asked, []);
  });
});
