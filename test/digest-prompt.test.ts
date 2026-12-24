import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import { utf8Length } from "../src/core/contract/encoding.ts";
import { digestPrompt } from "../src/features/digest/core/digest-prompt.ts";
import type { LinkedPage } from "../src/features/digest/core/digest-prompt.ts";
import type { CommentCandidate } from "../src/features/thread/core/thread-selection.ts";

const NO_CATALOG = { topics: [], tags: [] };

const ITEM = { title: "A post", source: "reddit", postText: "A short post." };

function pageOf(text: string, title = "A page"): LinkedPage {
  return { url: "https://example.com/page", title, text };
}

function comment(index: number, body: string): CommentCandidate {
  return { id: `c${String(index)}`, parentId: null, body };
}

const RecordSchema = z.object({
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

    assert.ok((quotes.linked?.text.length ?? 0) < 14_000 / 2);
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
});
