import assert from "node:assert/strict";

import { it } from "vitest";

import { repeatsRemoved } from "../src/features/x/core/x-reply-repeat.ts";

const REPLY = "Never copy the database while somebody writes to it, because pages tear.";
const EIGHT = "never copy the database while somebody writes to";
const SEVEN = "never copy the database while somebody writes";

const NOT_NAMED: ReadonlySet<string> = new Set();

const line = (text: string) => ({ comment: "2", text });

const digest = (point: string) => [{ title: "A title", keyPoints: [point], fromComments: [] }];

it.each([
  { name: "8 words in a row", said: `He says: ${EIGHT} disk.`, repeats: true },
  { name: "7 words in a row", said: `He says: ${SEVEN} anything.`, repeats: false },
  {
    name: "8 words with other punctuation and case",
    said: "NEVER copy, the database: while (somebody) writes-to",
    repeats: true,
  },
  {
    name: "8 words split over two sentences by other words",
    said: "Never copy the database. That holds while somebody writes to it.",
    repeats: false,
  },
  {
    name: "8 words that the post says too",
    said: EIGHT,
    staying: [`As the post says, ${EIGHT} it.`],
    repeats: false,
  },
  {
    name: "8 characters of a language without spaces",
    gone: "数据库写入时不要复制文件",
    said: "写入时不要复制文",
    repeats: true,
  },
  {
    name: "one web address with many parts",
    gone: "See https://example.com/a/b/c/d/e/f/g/h/i/j",
    said: "Read https://example.com/a/b/c/d/e/f/g/h/i/j",
    repeats: false,
  },
])(
  "says whether a Digest repeats a removed reply: $name",
  ({ gone = REPLY, said, staying = [], repeats }) => {
    const removed = { goneIds: NOT_NAMED, gone: [gone], staying };

    assert.equal(repeatsRemoved(digest(said), removed), repeats);
  },
);

it("looks for the words in the title, in every key point and in the lines from the comments", () => {
  const plain = { title: "A title", keyPoints: ["A point"], fromComments: [line("A line")] };
  const removed = { goneIds: NOT_NAMED, gone: [REPLY], staying: [] };

  assert.ok(!repeatsRemoved([plain], removed));
  assert.ok(repeatsRemoved([plain, { ...plain, title: EIGHT }], removed));
  assert.ok(repeatsRemoved([{ ...plain, keyPoints: ["A point", EIGHT] }], removed));
  assert.ok(repeatsRemoved([{ ...plain, fromComments: [line(EIGHT)] }], removed));
});

it("counts a line from a removed reply as repeating it, whatever its words", () => {
  const said = [{ title: "A title", keyPoints: [], fromComments: [line("Kurz gesagt: warten.")] }];
  const repeatsWithout = (id: string) =>
    repeatsRemoved(said, { goneIds: new Set([id]), gone: [], staying: [] });

  assert.deepEqual([repeatsWithout("1"), repeatsWithout("2")], [false, true]);
});
