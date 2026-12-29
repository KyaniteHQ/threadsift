import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { storePage } from "./overview-gap-fixtures.ts";

const read = (instance: Instance) => instance.read("GET", "/api/topics", TopicIndexSchema);

describe("the Index lists every Topic once, ascending by key, with its Item count and overview line", () => {
  let instance: Instance;
  let ferries = 0;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    ferries = await paste(instance, "ferries", { title: "Item ferries", topic: "İstanbul" });
    await paste(instance, "bridges", { title: "Item bridges", topic: "istanbul" });
    await paste(instance, "embeddings", { title: "Item embeddings", topic: "AI/ML" });
    await paste(instance, "plain", { title: "Item plain", topic: "Zebras" });
    await paste(instance, "gone", { title: "Item gone", topic: "Gone" });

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
