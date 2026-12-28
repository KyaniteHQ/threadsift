import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { getListedItem } from "../src/features/item/core/item-selection.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { withdrawnQuote } from "./x-passage-race.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("stops before a quoted post, and at the line that says quoted posts were not saved once X reports that post gone", async () => {
    const id = "1000000000000000122";
    const quoted = "1000000000000000121";
    const own = "The post's own words, before the quote.";
    const value = thread([], { id, text: own });
    const { id: itemId } = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify({
        ...value,
        post: {
          ...value.post,
          quoted: [{ id: quoted, author: "carol", text: "The quoted words.", postedAt: null }],
        },
      }),
      digest: { ...DIGEST, keptComments: [] },
    });
    const excerpt = async () => (await getListedItem(instance.core.db, itemId))?.excerpt;

    await instance.settledItem(itemId);
    assert.equal(await excerpt(), own);

    assert.deepEqual(await withdrawnQuote(instance, quoted), {
      kind: "applied",
      removed: 1,
      refreshed: 0,
    });
    assert.equal(
      (await instance.detail(itemId)).postText,
      `${own}\n\n> Quoted posts were not saved.`,
    );
    assert.equal(await excerpt(), own);
  });
});
