import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { jobLoopIdle } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { redditAddressOf } from "./reddit-fixtures.ts";

const EMBED = {
  title: "  A   thread ",
  author_name: "ada",
  html: '<a href="https://example.com/r/other/">x</a><a href="https://www.reddit.com/r/notes/comments/1/">r/notes</a>',
};

const PAGE = { title: "A page", markdown: "The text of a post, and what others said below it." };

const SENT: Readonly<Record<string, Readonly<Record<string, Json>>>> = {
  "a captured page": { page: PAGE },
  "a thread": { content: "[]" },
};

describe("a Reddit link", () => {
  let instance: Instance;
  let embed: typeof EMBED;
  let reddit: Awaited<ReturnType<typeof outsideServer>>;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    embed = EMBED;
    reddit = await outsideServer(() => Response.json(embed));
    vi.spyOn(instance.core.network, "get").mockImplementation(reddit.network.get);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
    await reddit.stop();
  });

  it.each(Object.entries(SENT))("is refused when it comes with %s", async (_, sent) => {
    const url = redditAddressOf("sent1");
    const { status, body } = await instance.send("POST", "/api/v1/items", { url, ...sent });

    assert.equal(status, 400, body);
    assert.equal(await instance.itemTotal(), 0);
  });

  it("becomes an Item with the title, author and community from the embed service, and no text", async () => {
    const answer = await instance.send("POST", "/api/v1/items", { url: redditAddressOf("link1") });

    assert.equal(answer.status, 201, answer.body);

    const { status, title, author, community, postText, comments } = await instance
      .settledItem(1)
      .then(() => instance.detail(1));

    assert.deepEqual(
      { status, title, author, community, postText, nodes: comments.nodes },
      {
        status: "ready",
        title: "A thread",
        author: "ada",
        community: "notes",
        postText: null,
        nodes: [],
      },
    );
    assert.deepEqual(
      new Set(reddit.asked.map(({ url }) => new URL(url).pathname)),
      new Set(["/oembed"]),
    );
  });

  it("has no author when Reddit says that the account was deleted", async () => {
    embed = { ...EMBED, author_name: "[account deleted]" };

    const answer = await instance.send("POST", "/api/v1/items", { url: redditAddressOf("gone1") });

    assert.equal(answer.status, 201, answer.body);
    await instance.settledItem(1);

    const { author, community } = await instance.detail(1);

    assert.deepEqual({ author, community }, { author: null, community: "notes" });
  });

  it("keeps its title, author and community when Reddit answers that the post was deleted, and takes a new title again", async () => {
    const url = "https://www.reddit.com/comments/gone2";
    const saves = async () => {
      const { status, body } = await instance.send("POST", "/api/v1/items", { url });

      assert.ok(status === 200 || status === 201, body);
      await jobLoopIdle(instance);

      const { title, author, community } = await instance.detail(1);

      return [title, author, community];
    };

    const saved = await saves();

    assert.deepEqual(saved, ["A thread", "ada", "notes"]);
    embed = { title: "[deleted by user]", author_name: "[account deleted]", html: "" };
    assert.deepEqual(await saves(), saved);
    embed = { ...EMBED, title: "A new title" };
    assert.deepEqual(await saves(), ["A new title", "ada", "notes"]);
  });

  it.each([
    ["https://www.reddit.com/comments/link2", 0],
    ["https://www.reddit.com/r/notes/comments/link2/a/", 1],
  ])(
    "is found by the community that the Reader shows, after a second save of %s got none",
    async (url, left) => {
      const saves = async () => {
        const { status, body } = await instance.send("POST", "/api/v1/items", { url });

        assert.ok(status === 200 || status === 201, body);
        await jobLoopIdle(instance);

        const { items, search } = await instance.read(
          "GET",
          "/api/v1/items?q=notes",
          ItemListResponseSchema,
        );

        return search?.close === true ? 0 : items.length;
      };

      assert.equal(await saves(), 1);
      embed = { ...EMBED, html: "" };
      assert.deepEqual([await saves(), (await instance.detail(1)).community], [left, null]);
    },
  );
});
