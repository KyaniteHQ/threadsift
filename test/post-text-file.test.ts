import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { placePostText } from "../src/features/thread/core/post-text-files.ts";
import { itemTextAt } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

describe("a post text over 1,000,000 UTF-8 bytes is stored as a file, and a shorter one stays in the Item row", () => {
  let instance: Instance;
  let itemId: number;

  const attemptKey = () => `items/${String(itemId)}/post-7-1.md`;

  const placed = (text?: string | null) =>
    placePostText(instance.core, { itemId, attemptKey: attemptKey() }, text);

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "long-text", { title: "A long text", noDigest: true });
  });

  afterAll(() => instance.close());

  it("gives the Reader the whole text from the file the Item names", async () => {
    const text = `${"The long post text. ".repeat(60_000)}The end.`;

    assert.ok(new TextEncoder().encode(text).length > 1_000_000);

    const result = await placed(text);

    const key = result.columns?.postTextKey;

    assert.ok(key !== null && key !== undefined, "the text is placed in a file");
    itemTextAt(instance, itemId, key);

    assert.equal((await instance.detail(itemId)).postText, text);
  });
});
