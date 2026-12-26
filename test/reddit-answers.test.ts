import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { hiddenRepliesOf } from "../src/core/contract/reddit-tree.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { fetchedOfOembed } from "../src/features/reddit/core/oembed-details.ts";

const POST = "abc123";

const comment = (id: string, parent: string, replies: ReadonlyArray<unknown> = []) => ({
  kind: "t1",
  data: {
    id,
    author: "ada",
    body: `The words of ${id}.`,
    parent_id: parent,
    created_utc: 1,
    replies: { kind: "Listing", data: { children: replies } },
  },
});

const more = (parent: string, children: ReadonlyArray<string>) => ({
  kind: "more",
  data: { parent_id: parent, children },
});

const post = {
  id: POST,
  title: "A thread",
  author: "ada",
  subreddit: "notes",
  selftext: "",
  created_utc: 1,
};

describe("the replies that Reddit leaves out of a thread", () => {
  it("are asked for by their own ids, or by their parent when Reddit names none", () => {
    const content = JSON.stringify([
      { kind: "Listing", data: { children: [{ kind: "t3", data: post }] } },
      {
        kind: "Listing",
        data: {
          children: [
            comment("one", `t3_${POST}`, [more("t1_one", ["two", "three"])]),
            comment("four", `t3_${POST}`, [more("t1_four", [])]),
          ],
        },
      },
    ]);

    assert.deepEqual(hiddenRepliesOf(content, POST), ["two", "three", "four"]);
  });
});

const refused = () => Promise.reject(new Error("Only the short answer is read"));

describe("the short answer of Reddit about a post", () => {
  it("gives the title, the author, and the community from the first link to one", async () => {
    const answer = {
      title: "  A   thread ",
      author_name: "ada",
      html: '<a href="https://example.com/r/other/">x</a><a href="https://www.reddit.com/r/notes/comments/1/">r/notes</a>',
    };

    const read = await fetchedOfOembed(
      {
        get: () => Promise.resolve(networkResponseOf(wireResponseOf(Response.json(answer)))),
        post: refused,
        request: refused,
      },
      `https://www.reddit.com/comments/${POST}`,
      AbortSignal.timeout(10_000),
    );

    assert.deepEqual(read, {
      status: "ok",
      found: { title: "A thread", author: "ada", community: "notes", content: null },
    });
  });
});
