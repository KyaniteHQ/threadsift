import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { botInstance, selectGrokBot } from "./bot-task-fixtures.ts";
import { botProviderInstance } from "./grok-bot-provider-fixtures.ts";
import type { Instance, Json } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { DIGEST, hopThreadOf, toolsOf } from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";

const ADDRESS = redditAddressOf("q1");

const PAGE = {
  markdown: "The post text is long enough for the page reader to keep it.\n\n".repeat(12),
  title: "A thread",
};

const SAVES = {
  "a thread pasted with its comments": async (instance: Instance) =>
    (await toolsOf(instance).paste(ADDRESS, hopThreadOf("q1", {}))).item.id,
  "a post text the Extension read from the page": async (instance: Instance) =>
    (
      await instance.read("POST", "/api/items", SavedItemResponseSchema, {
        url: ADDRESS,
        page: PAGE,
      })
    ).item.id,
} as const satisfies Readonly<Record<string, (instance: Instance) => Promise<number>>>;

const StoredJob = z.object({ state: z.string() });

const FetchResult = z.object({ fetch_result: z.string().nullable() });

const Generations = z.object({ item: z.number(), digest: z.number() });

describe("a saved Reddit thread that has a Digest source gets a Digest job when Grok Bot is the Provider", () => {
  for (const [save, saved] of Object.entries(SAVES)) {
    it(save, async () => {
      const instance = await botProviderInstance();

      try {
        const id = await saved(instance);

        await until(
          `the fetch of Item ${String(id)} is ok`,
          () =>
            instance.database.rows(FetchResult, "select fetch_result from items where id = ?", id),
          ([stored]) => stored?.fetch_result === "ok",
        );

        const opened = instance.database.rows(
          StoredJob,
          "select state from jobs where kind = 'digest' and item_id = ?",
          id,
        );

        assert.equal(opened.length, 1);
        assert.equal((await instance.detail(id)).digestOutcome, "pending");
      } finally {
        await instance.close();
      }
    });
  }
});

it("opens a Digest job for the current text when a repeat Paste finds a Digest of older text with no failure and no open job", async (context) => {
  const instance = await botInstance();
  context.after(() => instance.close());

  const save = async (version: string, extra: Readonly<Record<string, Json>> = {}) => {
    const markdown = `The ${version} version of the post text is long enough for the page reader to keep it.\n\n`;
    const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
      url: "https://example.com/older-digest",
      page: { markdown: markdown.repeat(12), title: "A page" },
      ...extra,
    });

    return item.id;
  };
  const generations = (id: number) =>
    instance.database.rows(
      Generations,
      "select items.generation as item, digests.generation as digest from items join digests on digests.item_id = items.id where items.id = ?",
      id,
    );

  const id = await save("first", { digest: DIGEST });

  await until(
    `Item ${String(id)} has a Digest`,
    () => generations(id),
    (rows) => rows.length === 1,
  );
  await save("second");
  await instance.settledItem(id);
  instance.database.exec("update items set digest_failure = null where id = ?", id);
  await selectGrokBot(instance);
  await save("second");

  assert.deepEqual(
    await until(
      `Item ${String(id)} stores the repeat Paste`,
      () => generations(id),
      ([stored]) => stored?.item === 3,
    ),
    [{ item: 3, digest: 1 }],
  );
  assert.equal((await instance.detail(id)).digestOutcome, "pending");
});
