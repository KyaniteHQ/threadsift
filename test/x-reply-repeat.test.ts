import assert from "node:assert/strict";

import { it } from "vitest";

import { repeatsRemoved } from "../src/features/x/core/x-reply-repeat.ts";

const REPLY = "Never copy the database while somebody writes to it, because pages tear.";
const EIGHT = "never copy the database while somebody writes to";
const SEVEN = "never copy the database while somebody writes";

const digest = (summary: string) => [{ title: "A title", summary, keyPoints: ["A point"] }];

it.each([
  { name: "8 words in a row", summary: `He says: ${EIGHT} disk.`, repeats: true },
  { name: "7 words in a row", summary: `He says: ${SEVEN} anything.`, repeats: false },
  {
    name: "8 words with other punctuation and case",
    summary: "NEVER copy, the database: while (somebody) writes-to",
    repeats: true,
  },
  {
    name: "8 words split over two sentences by other words",
    summary: "Never copy the database. That holds while somebody writes to it.",
    repeats: false,
  },
  {
    name: "8 words that the post says too",
    summary: EIGHT,
    staying: [`As the post says, ${EIGHT} it.`],
    repeats: false,
  },
  {
    name: "8 characters of a language without spaces",
    gone: "数据库写入时不要复制文件",
    summary: "写入时不要复制文",
    repeats: true,
  },
  {
    name: "one web address with many parts",
    gone: "See https://example.com/a/b/c/d/e/f/g/h/i/j",
    summary: "Read https://example.com/a/b/c/d/e/f/g/h/i/j",
    repeats: false,
  },
])(
  "says whether a Digest repeats a removed reply: $name",
  ({ gone = REPLY, summary, staying = [], repeats }) => {
    assert.equal(repeatsRemoved(digest(summary), { gone: [gone], staying }), repeats);
  },
);

it("looks for the words in the title and in every key point", () => {
  const plain = { title: "A title", summary: "Short.", keyPoints: ["A point"] };
  const removed = { gone: [REPLY], staying: [] };

  assert.ok(!repeatsRemoved([plain], removed));
  assert.ok(repeatsRemoved([plain, { ...plain, title: EIGHT }], removed));
  assert.ok(repeatsRemoved([{ ...plain, keyPoints: ["A point", EIGHT] }], removed));
});
