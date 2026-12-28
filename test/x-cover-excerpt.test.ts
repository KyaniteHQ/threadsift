import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { getListedItem } from "../src/features/item/core/item-selection.ts";
import { upgradedDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

describe("the cover of an X Item shows the post's own words and leaves out the Quote chain", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("stops at the line that says quoted posts were not saved in an Item saved before the update that stores the place of each post", async () => {
    const own = "The post's own words, before the quote.";
    using upgraded = upgradedDatabase(
      "0020_x_posts.sql",
      "insert into items (id, source, kind, normalized_url, original_url, saved_at, author, post_text) values (1, 'x', 'x-post', 'https://x.com/i/status/1000000000000000122', 'https://x.com/someone/status/1000000000000000122', 1, 'someone', ?)",
      `${own}\n\n> Quoted posts were not saved.`,
    );

    assert.equal((await getListedItem(upgraded.db, 1))?.excerpt, own);
  });
});
