import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { accept } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { pasteTopics } from "./overview-gap-fixtures.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

describe("the address of a merged-away Topic opens the Topic it was merged into", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await pasteTopics(instance, {
      ML: ["ml"],
      "Machine learning": ["machine-learning"],
      "Artificial intelligence": ["ai"],
    });
    assert.equal(
      (await accept(instance, proposeTopics(instance, ["ML", "Machine learning"]))).status,
      200,
    );
  });

  afterAll(() => instance.close());

  describe("after both merges", () => {
    beforeAll(async () => {
      assert.equal(
        (
          await accept(
            instance,
            proposeTopics(instance, ["Machine learning", "Artificial intelligence"]),
          )
        ).status,
        200,
      );
    });

    it("resolves a chain of merges from the first merged-away key to the last survivor", async () => {
      const page = await instance.read("GET", "/api/topics/ml", TopicPageSchema);

      assert.deepEqual([page.topic.key, page.items.length], ["artificial intelligence", 3]);
    });
  });
});
