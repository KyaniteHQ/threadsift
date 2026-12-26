import assert from "node:assert/strict";

import { it } from "vitest";

import { parseRedditThread } from "../src/features/reddit/core/reddit-json.ts";
import type { Json } from "./instance.ts";
import { listing, threadOf } from "./reader-thread-fixtures.ts";

const POST = "t3_p1";

function comment(
  id: string,
  parent: string,
  replies: ReadonlyArray<Json> = [],
  body = `Body ${id}.`,
) {
  return {
    kind: "t1",
    data: {
      id,
      author: `user_${id}`,
      body,
      parent_id: parent,
      score: 1,
      created_utc: 1_700_000_100,
      replies: replies.length === 0 ? "" : listing(replies),
    },
  };
}

function read(
  commentId: string | undefined,
  children: ReadonlyArray<Json>,
  post: Readonly<Record<string, Json>> = {},
) {
  const parsed = parseRedditThread([threadOf("p1", post, children)], {
    postId: "p1",
    commentId,
    community: "links",
  });

  return parsed.kind === "thread"
    ? {
        text: parsed.thread.postText,
        nodes: parsed.thread.nodes.map(({ id, parentId, depth }) => [id, parentId, depth]),
      }
    : parsed.kind;
}

const ANSWERED = comment("c1", POST, [
  comment("c2", "t1_c1", [comment("c3", "t1_c2")]),
  comment("c4", "t1_c1"),
]);

it("reads a linked comment with all its own replies, whether or not another comment follows", () => {
  const own = {
    text: "Body c1.",
    nodes: [
      ["c2", null, 0],
      ["c3", "c2", 1],
      ["c4", null, 0],
    ],
  };

  assert.deepEqual(read("c1", [ANSWERED]), own);
  assert.deepEqual(read("c1", [ANSWERED, comment("c5", POST)]), own);
  assert.deepEqual(read("c4", [ANSWERED]), { text: "Body c4.", nodes: [] });
});

it("reads no text from a removed post, and refuses a linked comment that was removed", () => {
  for (const gone of ["[removed]", "[deleted]", " "]) {
    assert.deepEqual(read(undefined, [], { selftext: gone }), { text: null, nodes: [] });
    assert.equal(read("c1", [comment("c1", POST, [], gone)]), "refused");
  }
});
