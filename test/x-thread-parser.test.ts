import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { XBotThreadSchema } from "../src/core/contract/x-wire.ts";
import { parseXThread, parseXThreadValue } from "../src/features/x/core/x-thread.ts";
import type { Json } from "./instance.ts";
import { POST_ID, authored, reply, thread } from "./x-thread-fixtures.ts";

const parsed = (content: Json, statusId = POST_ID) =>
  parseXThread(JSON.stringify(content), statusId);

const nodeIds = (content: Json): ReadonlyArray<string> => {
  const result = parsed(content);

  return result.kind === "thread" ? result.thread.nodes.map(({ id }) => id) : [];
};

const ID = 2_000_000_000_000_000_000n;

const some = (count: number) =>
  thread(Array.from({ length: count }, (_, index) => reply(ID + BigInt(index), POST_ID)));

describe("an X thread is read into the stored thread by parseXThread", () => {
  it("breaks a tie of times by the numeric id, for ids of different widths and ids above 2^53", () => {
    const ids = [10n, 9n, 100n, 9_007_199_254_740_993n, 9_007_199_254_740_992n];

    assert.deepEqual(
      nodeIds(thread(ids.map((id) => reply(id, POST_ID)))),
      [9n, 10n, 100n, 9_007_199_254_740_992n, 9_007_199_254_740_993n].map(String),
    );
  });

  it("orders siblings by the time in whole milliseconds, then by id", () => {
    const later = { postedAt: "2026-03-04T10:00:00.1239Z" };
    const earlier = { postedAt: "2026-03-04T10:00:00.1231Z" };

    assert.deepEqual(nodeIds(thread([reply(10n, POST_ID, earlier), reply(9n, POST_ID, later)])), [
      "9",
      "10",
    ]);
  });

  it("marks a joke, a bot, a bare agreement and an empty text as not eligible and stores no body for them", () => {
    const result = parsed(authored());
    const nodes = result.kind === "thread" ? result.thread.nodes : [];

    assert.deepEqual(
      nodes.map(({ eligible, body }) => [eligible, body === null]),
      [
        [false, true],
        [false, true],
        [true, false],
        [true, false],
        [true, false],
        [false, true],
      ],
    );
  });

  it("keeps the post fields: the handle, the time, the reported count and no community", () => {
    const result = parsed(authored());

    assert.equal(result.kind, "thread");

    if (result.kind !== "thread") return;

    const { title, author, community, postedAt, reported, nodes } = result.thread;

    assert.deepEqual(
      { title, author, community, postedAt, reported },
      {
        title: "How do you back up a SQLite file while the app is writing to it?",
        author: "someone",
        community: null,
        postedAt: Date.parse("2026-03-04T09:00:00Z"),
        reported: 6,
      },
    );
    assert.equal(nodes.find(({ id }) => id === "1000000000000000011")?.score, 12);
    assert.equal(nodes.find(({ id }) => id === "1000000000000000012")?.score, null);
  });

  it("takes exactly 500 replies", () => {
    const result = parsed(some(500));
    assert.equal(result.kind, "thread");
    assert.equal(result.thread.nodes.length, 500);
  });
});

const titleOf = (text: string): string | null => {
  const result = parsed(thread([], { text }));

  assert.equal(result.kind, "thread");

  return result.thread.title;
};

const readFromBot = (text: string) => {
  const result = parseXThreadValue(
    XBotThreadSchema.parse({
      post: {
        id: POST_ID,
        author: "someone",
        text,
        postedAt: "2026-03-04T09:00:00Z",
        replies: 0,
        images: [],
        quoted: [],
      },
      replies: [],
    }),
    POST_ID,
  );

  assert.equal(result.kind, "thread");

  return result.thread;
};

describe("the title of an X post is the first line of its text, cut at a word to 120 characters", () => {
  it("takes the first line that is not blank, whichever way the lines end", () => {
    assert.equal(titleOf("\n  \nFirst line here\nSecond line"), "First line here");
    assert.equal(titleOf("First\rSecond"), "First");
    assert.equal(titleOf("First\u2028Second"), "First");
    assert.equal(titleOf("First\r\nSecond"), "First");
  });

  it("gives a post whose text is empty no title and no post text, and one whose text is only blank lines no title", () => {
    const { title, postText } = readFromBot("");

    assert.deepEqual([title, postText], [null, null]);
    assert.equal(readFromBot("\n  \n").title, null);
  });

  it("cuts a long line at the last word that fits", () => {
    const line = `${"word ".repeat(40)}end`;

    assert.equal(titleOf(line), "word ".repeat(24).trimEnd());
  });

  it("cuts a line with no space at 120 characters and keeps a surrogate pair whole", () => {
    assert.equal(Array.from(titleOf("😀".repeat(130)) ?? "").length, 120);
  });
});
