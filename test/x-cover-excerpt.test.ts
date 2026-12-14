import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread, withQuote } from "./x-thread-fixtures.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  const excerptOf = async (id: string, content: Json): Promise<string | null | undefined> => {
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify(content),
      digest: { ...DIGEST, keptComments: [] },
    });

    await instance.settledItem(item.id);

    return (await instance.read("GET", "/api/items?source=x", ItemReadResponseSchema)).items.find(
      (entry) => entry.id === item.id,
    )?.excerpt;
  };

  it("stops the excerpt where the quoted posts start", async () => {
    const id = "1000000000000000113";
    const own = "The post's own words, before the quote.";

    assert.equal(await excerptOf(id, withQuote(thread([], { id, text: own }))), own);
  });

  it("keeps the text of a post whose author typed a quote line, including the text after it", async () => {
    const id = "1000000000000000114";
    const text = "Before the typed quote.\n\n> a quote the author typed\n\nAfter the typed quote.";

    assert.equal(
      await excerptOf(id, thread([], { id, text })),
      "Before the typed quote.\na quote the author typed\nAfter the typed quote.",
    );
  });

  it("cuts at the Quote chain and not at a quote line the author typed", async () => {
    const id = "1000000000000000115";
    const text = "Before the typed quote.\n\n> a quote the author typed\n\nAfter the typed quote.";

    assert.equal(
      await excerptOf(id, withQuote(thread([], { id, text }))),
      "Before the typed quote.\na quote the author typed\nAfter the typed quote.",
    );
  });
});
