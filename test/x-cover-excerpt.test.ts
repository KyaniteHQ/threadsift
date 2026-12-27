import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ItemReadResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { getListedItem } from "../src/features/item/core/item-selection.ts";
import { upgradedDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { AUTHOR, AUTHOR_ID, ROOT_ID, lookup, post, searchPage } from "./x-api-fixtures.ts";
import { xClient } from "./x-thread-client.ts";

const QUOTED_WORDS = "Walruses fold the broken index into a drawer.";

const idAfter = (offset: number) => String(BigInt(ROOT_ID) + BigInt(offset));

const QUOTED_ID = idAfter(-9);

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

  it("holds every word of the author and none of the quoted post, also when a line reads like the header of a quote", async () => {
    const texts = new Map<string, string>();
    const server = await listening((request) => {
      const { pathname } = new URL(request.url);
      const id = pathname.slice(pathname.lastIndexOf("/") + 1);

      return Response.json(
        pathname.startsWith("/2/tweets/search")
          ? searchPage([], [])
          : lookup(post({ id, text: texts.get(id) ?? "", quotes: QUOTED_ID }), {
              users: [
                { id: AUTHOR_ID, username: AUTHOR, name: "The author" },
                { id: "83", username: "walrus", name: "Walrus" },
              ],
              tweets: [
                post({
                  id: QUOTED_ID,
                  authorId: "83",
                  text: QUOTED_WORDS,
                  conversationId: QUOTED_ID,
                }),
              ],
            }),
      );
    });

    try {
      const reader = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

      try {
        await reader.setUp();
        await reader.send("PUT", "/api/settings/x-api", { token: "synthetic" });

        const saved = async (offset: number, words: string) => {
          const id = idAfter(offset);

          texts.set(id, words);

          const item = await xClient(reader).saved({ url: `https://x.com/${AUTHOR}/status/${id}` });

          await reader.settledItem(item.id);

          const listed = await reader.read("GET", "/api/items?source=x", ItemReadResponseSchema);
          const excerpt = listed.items.find(({ id: shown }) => shown === item.id)?.excerpt;
          const { postText } = await reader.detail(item.id);

          return { postText: postText ?? "", excerpt: excerpt ?? "" };
        };

        const { postText, excerpt } = await saved(1, "Only my words.");
        const header = postText.split("\n").find((line) => line.includes(QUOTED_ID)) ?? "";

        assert.ok(postText.includes(QUOTED_WORDS) && header !== "", postText);

        const typed = await saved(2, `First words.\n\n${header}\n\nLast words.`);
        const wordless = await saved(3, "");

        assert.deepEqual(
          [
            excerpt,
            wordless.excerpt,
            /First words[^]*Last words/u.test(typed.excerpt),
            typed.excerpt.includes(QUOTED_WORDS),
          ],
          ["Only my words.", "", true, false],
          typed.excerpt,
        );
      } finally {
        await reader.close();
      }
    } finally {
      await server.stop();
    }
  });
});
