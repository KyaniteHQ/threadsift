import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import { failureOf, storePage } from "./overview-gap-fixtures.ts";

describe("a published Digest opens the Topic overview run when a Provider is saved", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("shows the overview as pending after publication", async () => {
    await saveProvider(instance);
    await paste(instance, "opens", { title: "Opens an overview", topic: "Overview runs" });
    const { overview } = await instance.read("GET", "/api/topics/overview%20runs", TopicPageSchema);

    assert.equal(overview.provider, true);
    assert.equal(overview.state, "pending");
  });
});

const TOPIC = "Removals";

const TOPIC_PATH = topicApiPath(catalogKey(TOPIC));

const topicPage = (instance: Instance) => instance.read("GET", TOPIC_PATH, TopicPageSchema);

const saveAndPublish = (instance: Instance, slug: string) =>
  paste(instance, slug, { title: slug, topic: TOPIC });

async function deleteItem(instance: Instance, id: number): Promise<void> {
  assert.equal((await instance.send("DELETE", `/api/items/${String(id)}`)).status, 204);
}

describe("deleting an Item with no Provider saved", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("clears the overview and removes the stored page when the last Item leaves", async () => {
    const kept = await saveAndPublish(instance, "kept");
    const removed = await saveAndPublish(instance, "removed");

    storePage(instance, TOPIC, {
      builtFrom: "all",
      overview: `Only one Item matters [${String(kept)}]`,
    });

    await deleteItem(instance, removed);

    const { overview, items } = await topicPage(instance);
    assert.deepEqual(
      items.map(({ id }) => id),
      [kept],
    );
    assert.equal(overview.provider, false);
    assert.equal(overview.state, "idle");
    assert.equal(overview.text, null);

    await deleteItem(instance, kept);

    assert.equal((await topicPage(instance)).topic.itemCount, 0);
    assert.equal(failureOf(instance, TOPIC), undefined);
  });
});
