import assert from "node:assert/strict";

import { it } from "vitest";

import type { XReadReply, XReadThread } from "../src/core/contract/x-wire.ts";
import { answerOf } from "../src/features/x/core/x-api-answer.ts";
import { postTitle } from "../src/features/x/core/x-joined-post.ts";
import { readApiThread, readFetchedThread } from "../src/features/x/core/x-replies-ranked.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const ROOT = "1000000000000000001";

const FIRST_REPLY = 1_000_000_000_000_000_100n;

const FOX = "🦊";

const NOW = 1_800_000_000_000;

function threadWith(likes: ReadonlyArray<number>): XReadThread {
  return {
    post: {
      id: ROOT,
      author: "someone",
      text: "The post.",
      postedAt: null,
      replies: likes.length,
      images: [],
      quoted: [],
    },
    replies: likes.map((count, index): XReadReply => ({
      id: String(FIRST_REPLY + BigInt(index)),
      parentId: ROOT,
      author: "bob",
      text: `Reply ${String(index)}.`,
      postedAt: null,
      likes: count,
      images: [],
    })),
  };
}

const alike = (count: number, likes: number) => Array.from({ length: count }, () => likes);

it.each([
  { name: "all 20 of 20", likes: alike(20, 1), kept: 20 },
  { name: "20 when fewer hold 80% of the likes", likes: [1000, ...alike(29, 1)], kept: 20 },
  { name: "as many as hold 80% of the likes", likes: alike(30, 10), kept: 24 },
  { name: "40 when more would be needed", likes: alike(60, 10), kept: 40 },
])("keeps the replies of other people with the most likes: $name", async ({ likes, kept }) => {
  using stored = instanceDatabase();
  const itemId = await storedItem(stored.db);

  for (const read of [readApiThread, readFetchedThread]) {
    const result = await read(stored.db, itemId, ROOT, threadWith(likes.toReversed()), []);

    assert.ok(result.kind === "thread");
    assert.equal(result.thread.replies.length, kept);
    assert.equal(result.thread.leftOut ?? 0, likes.length - kept);
    assert.ok(result.thread.replies.some((reply) => reply.likes === Math.max(...likes)));
  }
});

it("cuts a title to 120 characters, never inside an emoji, and at a space where there is one", () => {
  assert.equal(postTitle(FOX.repeat(120), "someone"), FOX.repeat(120));
  assert.equal(postTitle(FOX.repeat(121), "someone"), FOX.repeat(120));
  assert.equal(postTitle("> [@other_one](https://x.com/other_one/status/1)\n> words", "me"), "@me");
  assert.equal(postTitle("> Quoted posts were not saved.", "me"), "@me");
  assert.equal(postTitle("> be me", "me"), "> be me");
  assert.equal(postTitle(`${FOX.repeat(100)} ${FOX.repeat(30)}`, "someone"), FOX.repeat(100));
});

it("waits until the time that X names when it limits the rate, and one minute when it names none still to come", () => {
  const until = (reset: string | null) =>
    answerOf({ status: 429, header: () => reset, text: "{}" }, NOW);

  assert.deepEqual(until(null), { kind: "limited", until: NOW + 60_000 });
  assert.deepEqual(until(String(NOW / 1000)), { kind: "limited", until: NOW + 60_000 });
  assert.deepEqual(until(String(NOW / 1000 + 10)), { kind: "limited", until: NOW + 10_000 });
  assert.deepEqual(until(String(NOW / 1000 + 900)), { kind: "limited", until: NOW + 900_000 });
});
