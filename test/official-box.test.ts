import assert from "node:assert/strict";

import { it } from "vitest";

import type { Item } from "../src/core/contract/item-wire.ts";
import { boxAddress, boxAnswer, officialPostOf } from "../web/src/reader/official-box.ts";
import { itemOf } from "./list-fixtures.ts";

const reddit = (normalizedUrl: string, community: string | null = null): Item => ({
  ...itemOf(1, 1),
  normalizedUrl,
  community,
});

const xPost = (normalizedUrl: string, xNote: Item["xNote"] = null): Item => ({
  ...itemOf(1, 1),
  source: "x",
  kind: "x-post",
  normalizedUrl,
  xNote,
  fetch: "not-requested",
  linkOnly: true,
});

const srcOf = (item: Item) => officialPostOf(item)?.src;

const x = (method: string, ...params: ReadonlyArray<unknown>) => ({
  "twttr.embed": { method, params },
});

it("frames only a post of X or Reddit, at an address made from the origin of its box and a checked id", () => {
  assert.deepEqual(
    [
      reddit("https://reddit.com/r/all/comments/z1c9z/", "IAmA"),
      reddit("https://reddit.com/r/all/comments/z1c9z/_/c60o0iw/"),
      reddit("https://reddit.com/r/all/comments/z1c9z/", "../../evil.test"),
      xPost("https://x.com/i/status/20"),
      xPost("https://x.com/i/status/20", "bot-not-set-up"),
    ].map((item) => srcOf(item)),
    [
      "https://embed.reddit.com/r/IAmA/comments/z1c9z/?embed=true",
      "https://embed.reddit.com/r/all/comments/z1c9z/_/c60o0iw/?embed=true",
      "https://embed.reddit.com/r/all/comments/z1c9z/?embed=true",
      "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true",
      "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true",
    ],
  );

  for (const origin of [
    "https://threadsift.test",
    "http://127.0.0.1:8080",
    "https://embed.reddit.com.evil.test",
    "https://platform.twitter.com.evil.test",
  ]) {
    assert.equal(srcOf(reddit(`${origin}/r/all/comments/z1c9z/`)), undefined, origin);
    assert.equal(srcOf(xPost(`${origin}/i/status/20`)), undefined, origin);
  }
});

it("asks the box for its dark look when the page is dark", () => {
  const post = officialPostOf(xPost("https://x.com/i/status/20"));

  assert.ok(post);
  assert.ok(!boxAddress(post, false).includes("theme"));
  assert.equal(new URL(boxAddress(post, true)).searchParams.get("theme"), "dark");
});

it("takes from a box only its height, kept within bounds, or that the post is gone", () => {
  assert.deepEqual(
    [
      boxAnswer("x", x("twttr.private.resize", { width: 550, height: 224 })),
      boxAnswer("x", JSON.stringify(x("twttr.private.resize", { height: 99_999 }))),
      boxAnswer("x", x("twttr.private.no_results")),
      boxAnswer("x", x("twttr.private.rendered", { height: 224 })),
      boxAnswer("reddit", '{"type":"resize.embed","data":316}'),
      boxAnswer("reddit", { type: "resize.embed", data: 1 }),
      boxAnswer("reddit", { type: "resize.embed", data: "316" }),
      boxAnswer("reddit", "{"),
      boxAnswer("reddit", null),
    ],
    [224, 2000, "gone", null, 316, 120, null, null, null],
  );
});
