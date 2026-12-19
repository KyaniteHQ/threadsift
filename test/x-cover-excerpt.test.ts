import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { getListedItem } from "../src/features/item/core/item-selection.ts";
import { upgradedDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { QUOTE_ID, reply, thread, withQuote } from "./x-thread-fixtures.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  const listed = async (itemId: number): Promise<string | null | undefined> =>
    (await instance.read("GET", "/api/items?source=x", ItemReadResponseSchema)).items.find(
      (entry) => entry.id === itemId,
    )?.excerpt;

  const excerptOf = async (id: string, content: Json): Promise<string | null | undefined> => {
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify(content),
      digest: { ...DIGEST, keptComments: [] },
    });

    await instance.settledItem(item.id);

    return listed(item.id);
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

  it("keeps the text of a post whose author typed a link to an X post on a line of its own", async () => {
    const id = "1000000000000000116";
    const text = "Before the link.\n\n> https://x.com/ann/status/123\n\nAfter the link.";
    const kept = "Before the link.\nhttps://x.com/ann/status/123\nAfter the link.";

    assert.equal(await excerptOf(id, thread([], { id, text })), kept);
    assert.equal(await excerptOf(`${id}1`, withQuote(thread([], { id: `${id}1`, text }))), kept);
  });

  it("keeps the text of a post whose author typed the line that says quoted posts were not saved", async () => {
    const id = "1000000000000000117";
    const text = "Before the line.\n\n> Quoted posts were not saved.\n\nAfter the line.";

    assert.equal(
      await excerptOf(id, thread([], { id, text })),
      "Before the line.\nQuoted posts were not saved.\nAfter the line.",
    );
  });

  it("keeps the text of a post whose author typed a line shaped like the header of a quoted post", async () => {
    const id = "1000000000000000119";
    const text =
      "Before the typed line.\n\n> [@carol](https://x.com/carol/status/1000000000000000777)\n\nAfter the typed line.";
    const kept = "Before the typed line.\n@carol\nAfter the typed line.";

    assert.equal(await excerptOf(id, thread([], { id, text })), kept);
    assert.equal(await excerptOf(`${id}1`, withQuote(thread([], { id: `${id}1`, text }))), kept);
  });

  it("stops at the line that says quoted posts were not saved, which takes the place of a quoted post that X reports gone", async () => {
    const id = "1000000000000000120";
    const own = "The post's own words, before the quote.";
    const followUp = reply(BigInt(id) + 1n, id, { author: "someone", text: "A second part." });

    assert.equal(await excerptOf(id, withQuote(thread([followUp], { id, text: own }))), own);
    await appliedUnderLease(instance, [{ id: QUOTE_ID, action: "delete" }], Date.now());

    assert.equal(await listed(xClient(instance).itemIdOf(id)), own);
  });

  it("stops at the line that says quoted posts were not saved in an Item saved before the update that stores the place of each post", async () => {
    const own = "The post's own words, before the quote.";
    using upgraded = upgradedDatabase(
      "0020_x_posts.sql",
      "insert into items (id, source, kind, normalized_url, original_url, saved_at, author, post_text) values (1, 'x', 'x-post', 'https://x.com/i/status/1000000000000000122', 'https://x.com/someone/status/1000000000000000122', 1, 'someone', ?)",
      `${own}\n\n> Quoted posts were not saved.`,
    );

    assert.equal((await getListedItem(upgraded.db, 1))?.excerpt, own);
  });

  it("stops at the Quote chain whose header the source window cuts", async () => {
    const id = "1000000000000000118";
    const text = `[hello](https://example.com/${"x".repeat(4029)})`;

    assert.equal(await excerptOf(id, withQuote(thread([], { id, text }))), "hello");
  });
});
