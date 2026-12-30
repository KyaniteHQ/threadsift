import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import { utf8Length } from "../src/core/contract/encoding.ts";
import { digestPrompt } from "../src/features/digest/core/digest-prompt.ts";
import type { CommentCandidate } from "../src/features/item/core/thread-selection.ts";

const NO_CATALOG = { topics: [], tags: [] };

const REQUEST_BYTES = 3000;

const ROOM = AI_INPUT_BYTES - REQUEST_BYTES;

const ITEM = { title: "A post", source: "x", postText: "A short post." };

function textOf(character: string) {
  return { ...ITEM, postText: character.repeat(AI_INPUT_BYTES) };
}

function comment(index: number, body: string): CommentCandidate {
  return { id: `c${String(index)}`, parentId: null, body };
}

const RecordSchema = z.object({
  postText: z.string().nullable(),
  comments: z.array(
    z.object({ id: z.string(), parentId: z.string().nullable(), body: z.string() }),
  ),
});

function readyInput(
  item: Parameters<typeof digestPrompt>[0],
  comments: ReadonlyArray<CommentCandidate>,
  catalog: Parameters<typeof digestPrompt>[2],
) {
  const prompt = digestPrompt(item, comments, catalog, REQUEST_BYTES);

  if (prompt.kind !== "ready") throw new Error("the prompt did not fit");

  const [, record = ""] = prompt.input.split("\n");
  const parsed = RecordSchema.parse(JSON.parse(record));

  return {
    prompt,
    bytes: utf8Length(prompt.input),
    sent: parsed.comments,
    postText: parsed.postText,
  };
}

describe("the Digest prompt stays inside the input cap", () => {
  it("counts escapes and multibyte characters in serialised bytes and cuts at a code point", () => {
    const quotes = readyInput(textOf('"'), [], NO_CATALOG);
    const emoji = readyInput(textOf("\u{1F600}"), [], NO_CATALOG);
    const controls = readyInput(textOf("\u0001"), [], NO_CATALOG);

    for (const { bytes, postText } of [quotes, emoji, controls]) {
      assert.ok(bytes <= ROOM);
      assert.ok(ROOM - bytes < 8);
      assert.equal(postText?.isWellFormed(), true);
    }

    const { postText } = quotes;

    assert.ok(postText !== null && postText.length > 0 && postText.length < ROOM / 2);
  });

  it("still fits with a full catalog, and sends a long post whole before whole comments", () => {
    const catalog = {
      topics: Array.from({ length: 200 }, (_, index) => `Topic number ${String(index)} name`),
      tags: Array.from({ length: 500 }, (_, index) => `tag-${String(index)}-with-padding`),
    };

    const comments = Array.from({ length: 60 }, (_, index) => comment(index, "w".repeat(250)));
    const post = { ...ITEM, postText: "l".repeat(ROOM - 20_000) };

    const { bytes, postText, prompt, sent } = readyInput(post, comments, catalog);

    assert.ok(bytes <= ROOM);
    assert.equal(postText, post.postText);
    assert.ok(sent.length > 0 && sent.length < comments.length);

    assert.deepEqual(
      sent.map(({ id }) => id),
      prompt.submitted,
    );
    assert.ok(sent.every(({ body }) => body === "w".repeat(250)));
    assert.equal(prompt.counts.omitted, comments.length - sent.length);
  });

  it("refuses when the fixed fields and the request around them alone pass the cap", () => {
    const prompt = digestPrompt(
      { ...ITEM, title: "t".repeat(ROOM) },
      [],
      NO_CATALOG,
      REQUEST_BYTES,
    );

    assert.equal(prompt.kind, "too-large");
  });

  it("names the Topics and the Tags of the library before the Item", () => {
    const catalog = { topics: ["Databases", "Cooking"], tags: ["sqlite", "backups"] };
    const { prompt } = readyInput(ITEM, [], catalog);

    assert.deepEqual(JSON.parse(prompt.input.split("\n")[0] ?? ""), catalog);
  });

  const LONG = 40_000;
  const longComments = (count: number) =>
    Array.from({ length: count }, (_, index) => comment(index, "w".repeat(LONG)));

  it("gives the comments all the room that a short post leaves, the first ones first", () => {
    const { bytes, prompt } = readyInput(ITEM, longComments(9), NO_CATALOG);

    assert.deepEqual(
      prompt.submitted,
      prompt.submitted.map((_, at) => `c${String(at)}`),
    );
    assert.ok(prompt.submitted.length < 9);
    assert.ok(ROOM - bytes < LONG + 100);
  });

  it("skips a comment that does not fit and sends the ones after it", () => {
    const comments = [
      comment(1, "w".repeat(AI_INPUT_BYTES)),
      comment(2, "Short."),
      comment(3, "Too."),
    ];

    assert.deepEqual(readyInput(ITEM, comments, NO_CATALOG).prompt.submitted, ["c2", "c3"]);
  });
});
