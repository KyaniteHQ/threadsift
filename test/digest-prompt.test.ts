import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import { utf8Length } from "../src/core/contract/encoding.ts";
import { digestPrompt } from "../src/features/digest/core/digest-prompt.ts";
import type { LinkedPage } from "../src/features/digest/core/digest-prompt.ts";
import type { CommentCandidate } from "../src/features/item/core/thread-selection.ts";

const NO_CATALOG = { topics: [], tags: [] };

const ITEM = { title: "A post", source: "reddit", postText: "A short post." };

function pageOf(text: string, title = "A page"): LinkedPage {
  return { url: "https://example.com/page", title, text };
}

function comment(index: number, body: string): CommentCandidate {
  return { id: `c${String(index)}`, parentId: null, body };
}

const RecordSchema = z.object({
  postText: z.string().nullable(),
  comments: z.array(
    z.object({ id: z.string(), parentId: z.string().nullable(), body: z.string() }),
  ),
  linked: z.object({ url: z.string(), title: z.string(), text: z.string() }).optional(),
});

function readyInput(
  item: Parameters<typeof digestPrompt>[0],
  comments: ReadonlyArray<CommentCandidate>,
  catalog: Parameters<typeof digestPrompt>[2],
  page: LinkedPage | null,
) {
  const prompt = digestPrompt(item, comments, catalog, page);

  if (prompt.kind !== "ready") throw new Error("the prompt did not fit");

  const [, record = ""] = prompt.input.split("\n");
  const parsed = RecordSchema.parse(JSON.parse(record));

  return {
    prompt,
    bytes: utf8Length(prompt.input),
    sent: parsed.comments,
    linked: parsed.linked ?? null,
    postText: parsed.postText,
  };
}

describe("the Digest prompt carries the linked page inside the input cap", () => {
  it("counts escapes and multibyte characters in serialised bytes and cuts at a code point", () => {
    const quotes = readyInput(ITEM, [], NO_CATALOG, pageOf('"'.repeat(20_000)));
    const emoji = readyInput(ITEM, [], NO_CATALOG, pageOf("\u{1F600}".repeat(20_000)));
    const controls = readyInput(ITEM, [], NO_CATALOG, pageOf("\u0001".repeat(20_000)));

    for (const { bytes, linked } of [quotes, emoji, controls]) {
      assert.ok(bytes <= AI_INPUT_BYTES);
      assert.ok(AI_INPUT_BYTES - bytes < 8);
      assert.equal(linked?.text.isWellFormed(), true);
    }

    assert.ok(quotes.linked);
    assert.ok(quotes.linked.text.length > 0 && quotes.linked.text.length < 14_000 / 2);
  });

  it("still fits with a full catalog and keeps whole comments only", () => {
    const catalog = {
      topics: Array.from({ length: 200 }, (_, index) => `Topic number ${String(index)} name`),
      tags: Array.from({ length: 500 }, (_, index) => `tag-${String(index)}-with-padding`),
    };

    const comments = Array.from({ length: 60 }, (_, index) => comment(index, "w".repeat(250)));

    const { bytes, linked, prompt, sent } = readyInput(
      ITEM,
      comments,
      catalog,
      pageOf("l".repeat(30_000)),
    );

    assert.ok(bytes <= AI_INPUT_BYTES);
    assert.ok((linked?.text.length ?? 0) > 0);

    assert.deepEqual(
      sent.map(({ id }) => id),
      prompt.submitted,
    );
    assert.ok(sent.every(({ body }) => body === "w".repeat(250)));
    assert.equal(prompt.counts.omitted, comments.length - sent.length);
  });

  it("refuses when the fixed fields alone pass the cap, whatever the linked page", () => {
    const prompt = digestPrompt(
      { ...ITEM, title: "t".repeat(15_000) },
      [],
      NO_CATALOG,
      pageOf("x"),
    );

    assert.equal(prompt.kind, "too-large");
  });

  it("names the Topics and the Tags of the library before the Item", () => {
    const catalog = { topics: ["Databases", "Cooking"], tags: ["sqlite", "backups"] };
    const { prompt } = readyInput(ITEM, [], catalog, null);

    assert.deepEqual(JSON.parse(prompt.input.split("\n")[0] ?? ""), catalog);
  });

  const LONG = 3000;
  const longComments = (count: number) =>
    Array.from({ length: count }, (_, index) => comment(index, "w".repeat(LONG)));

  it("gives the comments all the room that a short post leaves, the first ones first", () => {
    const { bytes, prompt } = readyInput(ITEM, longComments(9), NO_CATALOG, null);

    assert.deepEqual(
      prompt.submitted,
      prompt.submitted.map((_, at) => `c${String(at)}`),
    );
    assert.ok(prompt.submitted.length < 9);
    assert.ok(AI_INPUT_BYTES - bytes < LONG + 100);
  });

  it("leaves half of the room to the text of a long post", () => {
    const post = { ...ITEM, postText: "p".repeat(AI_INPUT_BYTES) };
    const { bytes, prompt, postText } = readyInput(post, longComments(9), NO_CATALOG, null);

    assert.ok((postText?.length ?? 0) >= AI_INPUT_BYTES / 2 - 200);
    assert.ok(prompt.submitted.length > 0);
    assert.ok(AI_INPUT_BYTES - bytes < 8);
  });

  it("sends every comment that fits in half of the room beside a long post", () => {
    const post = { ...ITEM, postText: "p".repeat(AI_INPUT_BYTES) };
    const comments = Array.from({ length: 200 }, (_, index) => comment(index, "w".repeat(100)));
    const { prompt, sent } = readyInput(post, comments, NO_CATALOG, null);
    const one = utf8Length(JSON.stringify(sent.at(-1))) + 1;
    const used = utf8Length(JSON.stringify(sent));

    assert.equal(prompt.kind, "ready");
    assert.ok(used <= AI_INPUT_BYTES / 2);
    assert.ok(used + one > AI_INPUT_BYTES / 2 - 200, `${String(used)} bytes of comments`);
  });

  it("leaves the model room in its answer to name every comment that it was sent", () => {
    const comments = Array.from({ length: 150 }, (_, at) => comment(at + 1, "A reply."));
    const many = readyInput(ITEM, comments, NO_CATALOG, null).prompt;
    const none = readyInput(ITEM, [], NO_CATALOG, null).prompt;

    assert.equal(many.submitted.length, comments.length);
    assert.ok(
      many.maxOutputTokens - none.maxOutputTokens >=
        utf8Length(comments.map(({ id }) => `"${id}"`).join(",")),
    );
  });

  it("skips a comment that does not fit and sends the ones after it", () => {
    const comments = [
      comment(1, "w".repeat(AI_INPUT_BYTES)),
      comment(2, "Short."),
      comment(3, "Too."),
    ];

    assert.deepEqual(readyInput(ITEM, comments, NO_CATALOG, null).prompt.submitted, ["c2", "c3"]);
  });
});
