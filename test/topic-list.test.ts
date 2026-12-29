import assert from "node:assert/strict";

import { it } from "vitest";

import { TopicListSchema } from "../src/core/contract/topic-list-contract.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

it("lists each Topic once with its Item count, İstanbul and istanbul as one, in the order of the keys", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await paste(instance, "ferries", { title: "Item ferries", topic: "İstanbul" });
  await paste(instance, "bridges", { title: "Item bridges", topic: "istanbul" });
  await paste(instance, "embeddings", { title: "Item embeddings", topic: "AI/ML" });
  await paste(instance, "plain", { title: "Item plain", topic: "Zebras" });

  assert.deepEqual(await instance.read("GET", "/api/topics", TopicListSchema), {
    topics: [
      { name: "AI/ML", itemCount: 1 },
      { name: "İstanbul", itemCount: 2 },
      { name: "Zebras", itemCount: 1 },
    ],
    next: null,
  });
});
