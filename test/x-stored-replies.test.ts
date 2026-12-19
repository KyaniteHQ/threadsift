import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { guardHolds } from "../src/core/kernel/guards.ts";
import { isByAuthor } from "../src/features/thread/core/thread-parse.ts";
import type { ThreadNode } from "../src/features/thread/core/thread-rows.ts";
import {
  fewerXRepliesThanStored,
  holdsAtLeastStoredXReplies,
} from "../src/features/x/core/x-stored-replies.ts";
import { Instance } from "./instance.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";
import { threadBy } from "./x-verify-stored-fixtures.ts";

const SAVED = "1000000000000000101";

const commentsBy = (
  authors: ReadonlyArray<string>,
  postAuthor: string,
): ReadonlyArray<ThreadNode> =>
  authors.map((author, position) => ({
    id: String(1_000_000_000_000_000_201n + BigInt(position)),
    parentId: null,
    position,
    depth: 0,
    kind: "comment",
    author,
    body: "A reply with words that a reader keeps",
    score: null,
    postedAt: null,
    eligible: true,
    byAuthor: isByAuthor({ author: postAuthor }, { author }),
  }));

describe("a read is compared with the saved replies by the author of each", () => {
  let instance: Instance;
  let itemId: number;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const { saved, itemIdOf } = xClient(instance);

    await saved({ url: xAddressOf(SAVED), content: JSON.stringify(threadBy(SAVED, "someone")) });
    itemId = itemIdOf(SAVED);
  });

  after(async () => {
    await instance.close();
  });

  const refused = (authors: ReadonlyArray<string>, author: string) =>
    fewerXRepliesThanStored(instance.core.db, itemId, {
      nodes: commentsBy(authors, author),
      followUps: 0,
    });

  const published = (authors: ReadonlyArray<string>, author: string) =>
    guardHolds(
      instance.core.db,
      holdsAtLeastStoredXReplies(itemId, { nodes: commentsBy(authors, author), followUps: 0 }),
    );

  it("takes the saved answers of the author for the author's when the author changed their handle", async () => {
    const renamed = ["bob", "somebody", "carol"];

    assert.equal(await refused(renamed, "somebody"), false);
    assert.equal(await published(renamed, "somebody"), true);
  });

  it("still refuses a read that holds fewer replies of other people than the Item saved", async () => {
    const fewer = ["bob", "somebody", "somebody"];

    assert.equal(await refused(fewer, "somebody"), true);
    assert.equal(await published(fewer, "somebody"), false);
  });
});
