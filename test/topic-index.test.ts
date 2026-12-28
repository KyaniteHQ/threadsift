import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { storePage } from "./overview-gap-fixtures.ts";

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

const PAGE = { markdown: Array.from({ length: 6 }, () => SENTENCE).join("\n\n"), title: "A page" };

function digestFor(topic: string, title: string): Json {
  return {
    title,
    topic,
    tags: ["notes"],
    summary: `${title} in two lines.`,
    keyPoints: [`${title} in one line`],
  };
}

async function save(instance: Instance, slug: string, topic: string): Promise<number> {
  const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
    url: `https://example.com/index/${slug}`,
    page: PAGE,
    digest: digestFor(topic, `Item ${slug}`),
  });

  await instance.settledItem(item.id);

  return item.id;
}

const read = (instance: Instance, query = "") =>
  instance.read("GET", `/api/topics${query}`, TopicIndexSchema);

describe("the Index lists every Topic once, ascending by key, with its Item count and overview line", () => {
  let instance: Instance;
  let ferries = 0;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    ferries = await save(instance, "ferries", "İstanbul");
    await save(instance, "bridges", "istanbul");
    await save(instance, "embeddings", "AI/ML");
    await save(instance, "plain", "Zebras");
    await save(instance, "gone", "Gone");

    storePage(instance, "İstanbul", {
      builtFrom: [],
      overview: `\nFerries cross the Bosphorus all day [${String(ferries)}] [12]\nThe bridges join the two shores [3]`,
    });
    storePage(instance, "AI/ML", {
      builtFrom: [],
      overview: "Vectors for text [the docs] [12][13]",
      failure: "gave-up",
    });
  });

  afterAll(() => instance.close());

  it("gives İstanbul and istanbul one row, in the order of the keys", async () => {
    const { topics, next } = await read(instance);

    assert.deepEqual(
      topics.map(({ key, name, itemCount }) => [key, name, itemCount]),
      [
        ["ai/ml", "AI/ML", 1],
        ["gone", "Gone", 1],
        ["istanbul", "İstanbul", 2],
        ["zebras", "Zebras", 1],
      ],
    );
    assert.equal(topics.length, 4);
    assert.equal(next, null);
  });
});
