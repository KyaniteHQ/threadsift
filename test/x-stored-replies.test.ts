import assert from "node:assert/strict";

import { it } from "vitest";

import { fewerXRepliesThanStored } from "../src/features/item/core/stored-x-replies.ts";
import type { ThreadNode } from "../src/features/source/core/thread-rows.ts";
import { Instance } from "./instance.ts";
import { REDDIT_THREAD, paste } from "./library-fixtures.ts";

const reply = (byAuthor: boolean): ThreadNode => ({
  id: "r1",
  parentId: null,
  position: 0,
  depth: 0,
  kind: "comment",
  author: "someone",
  body: "A reply.",
  score: null,
  postedAt: null,
  eligible: true,
  byAuthor,
});

it("counts the stored replies in all, and those of other people on their own", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const item = await paste(instance, "thread", {
    title: "Thread",
    url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
    content: JSON.stringify(REDDIT_THREAD),
  });
  const fewer = (nodes: ReadonlyArray<ThreadNode>) =>
    fewerXRepliesThanStored(instance.core.db, item, { nodes, posts: [] });

  assert.equal(await fewer([]), true);
  assert.equal(await fewer([reply(true)]), true);
  assert.equal(await fewer([reply(false)]), false);
});
