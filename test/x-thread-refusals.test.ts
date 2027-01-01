import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { commentCount } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { authored, reply, thread, withQuote } from "./x-thread-fixtures.ts";

const SHORTENED = "1000000000000000010";

const POST = "1000000000000000003";

const LINK = xAddressOf(POST);

const one = (replies: ReturnType<typeof thread>["replies"], fields: Record<string, string> = {}) =>
  JSON.stringify(thread(replies, { id: POST, ...fields }));

interface Refusal {
  readonly name: string;
  readonly body: Json;
  readonly reason: RegExp;
}

const body = (content: Json): Json => ({ url: LINK, content });

const REFUSALS: ReadonlyArray<Refusal> = [
  { name: "text that is not JSON", body: body("{"), reason: /not readable JSON/u },
  {
    name: "a post id that is not the link's",
    body: body(one([], { id: "1000000000000000004" })),
    reason: /post id 1000000000000000004 is not the status id in the link/u,
  },
  {
    name: "a text of too many bytes, though not of too many characters",
    body: body(one([], { text: "ş".repeat(INLINE_TEXT_BYTES / 2 + 1) })),
    reason: /is longer than 1000000 bytes/u,
  },
  {
    name: "a reply whose stored row is too long, though its text is not",
    body: body(one([reply(2n, POST, { text: "\u0001".repeat(400_000) })])),
    reason: /the stored row of reply 2 is longer than \d+ bytes once escaped/u,
  },
  {
    name: "a cycle",
    body: body(one([reply(2n, 3n), reply(3n, 2n)])),
    reason: /forms a cycle/u,
  },
  {
    name: "a quoted post that is also a reply",
    body: body(JSON.stringify(withQuote(thread([reply(2n, POST)], { id: POST }), "2"))),
    reason: /quoted post 2 has the id of the post, a reply or another quoted post/u,
  },
  {
    name: "a quoted post that is newer than the post",
    body: body(JSON.stringify(withQuote(thread([], { id: POST }), "1000000000000000004"))),
    reason: /quoted post 1000000000000000004 is not older than the post that quotes it/u,
  },
];

describe("an X post sent with a Paste is refused with its own reason, and nothing is stored", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("answers 400 with the reason of each broken request", async () => {
    const { refused } = xClient(instance);

    const reasons = await Promise.all(REFUSALS.map((refusal) => refused(refusal.body)));

    REFUSALS.forEach(({ name, reason }, index) => {
      assert.match(reasons[index] ?? "", reason, name);
    });
  });

  it("refuses a Paste of an X thread with fewer replies than the saved one and keeps the saved one", async () => {
    const { saved, refused, itemIdOf } = xClient(instance);

    const whole = authored(SHORTENED);

    await saved({ url: xAddressOf(SHORTENED), content: JSON.stringify(whole) });

    const itemId = itemIdOf(SHORTENED);
    const stored = commentCount(instance, itemId);
    const shorter = thread(whole.replies.slice(0, -1), { id: SHORTENED });

    assert.equal(stored, whole.replies.length);
    assert.match(
      await refused({ url: xAddressOf(SHORTENED), content: JSON.stringify(shorter) }),
      /fewer replies/u,
    );
    assert.equal(commentCount(instance, itemId), stored);
  });

  it("refuses another text for a saved X thread from a token that may not delete, and keeps the saved one", async () => {
    const { saved, itemIdOf } = xClient(instance);
    const id = "1000000000000000020";
    const url = xAddressOf(id);
    const whole = authored(id);

    await saved({ url, content: JSON.stringify(whole) });

    const textOf = () =>
      instance.database.rows(
        z.object({ post_text: z.string() }),
        "select post_text from items where id = ?",
        itemIdOf(id),
      );
    const before = textOf();
    const token = await createAgentToken(instance, "adds", { scopes: ["add", "change"] });
    const { status, body: answer } = await instance.sendWithToken(
      token.value,
      "POST",
      "/api/v1/items",
      { url, content: JSON.stringify(thread(whole.replies, { id, text: "Other words." })) },
    );

    assert.equal(status, 403, answer);
    assert.partialDeepStrictEqual(JSON.parse(answer), { scope: "delete" });
    assert.deepEqual(textOf(), before);
  });
});
