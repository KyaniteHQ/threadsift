import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread, withQuote } from "./x-thread-fixtures.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("stops the excerpt where the quoted posts start", async () => {
    const id = "1000000000000000113";
    const own = "The post's own words, before the quote.";
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify(withQuote(thread([], { id, text: own }))),
      digest: { ...DIGEST, keptComments: [] },
    });

    await instance.settledItem(item.id);

    const listed = (
      await instance.read("GET", "/api/items?source=x", ItemReadResponseSchema)
    ).items.find((entry) => entry.id === item.id);

    assert.equal(listed?.excerpt, own);
  });
});
