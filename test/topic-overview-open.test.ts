import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import {
  digestWait,
  failureOf,
  generationOf,
  HELD_TEXT,
  overviewJobs,
  queueOverview,
  retryAfterProvider,
  storePage,
  RETRY_AFTER_MS,
  waitingOverviews,
} from "./overview-gap-fixtures.ts";

describe("a published Digest opens the Topic overview run when a Provider is saved", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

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

function summary({ overview, topic }: Awaited<ReturnType<typeof topicPage>>) {
  return {
    state: overview.state,
    failure: overview.failure,
    text: overview.text,
    builtFrom: overview.builtFrom,
    items: topic.itemCount,
  };
}

describe("deleting an Item with no Provider saved", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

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

describe("a caller-sent Digest that moves an Item to another Topic", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("clears the old overview and queues a run only when a Provider is saved", async () => {
    const first = await saveAndPublish(instance, "first");
    const moved = await saveAndPublish(instance, "moved");
    storePage(instance, TOPIC, {
      builtFrom: "all",
      overview: `About both [${String(first)}][${String(moved)}]`,
    });

    const destination = "Destination";
    const remaining = await paste(instance, "remaining", {
      title: "Remaining",
      topic: destination,
    });
    await paste(instance, "moved", { title: "Moved", topic: destination });

    const { overview, items } = await topicPage(instance);
    assert.deepEqual(
      items.map(({ id }) => id),
      [first],
    );
    assert.equal(overview.provider, false);
    assert.equal(overview.state, "idle");
    assert.equal(overview.text, null);

    storePage(instance, destination, {
      builtFrom: "all",
      overview: `About the moved Item [${String(moved)}]`,
    });
    await saveProvider(instance);
    await paste(instance, "moved", { title: "Moved back", topic: TOPIC });

    const destinationPage = await instance.read(
      "GET",
      topicApiPath(catalogKey(destination)),
      TopicPageSchema,
    );
    assert.deepEqual(
      destinationPage.items.map(({ id }) => id),
      [remaining],
    );
    assert.equal(destinationPage.overview.provider, true);
    assert.equal(destinationPage.overview.state, "pending");
    assert.equal(destinationPage.overview.text, null);
  });
});

describe("deleting an Item with a Provider saved", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("counts them as not covered and keeps the Topic waiting for an overview", async () => {
    const cited = await saveAndPublish(instance, "cited");

    const other = await saveAndPublish(instance, "other");
    storePage(instance, TOPIC, {
      builtFrom: "all",
      overview: `About the cited one [${String(cited)}]\nAbout the other [${String(other)}]`,
    });
    await saveProvider(instance);
    await deleteItem(instance, cited);

    const page = await until(
      "the overview is built from no Item",
      () => topicPage(instance),
      ({ overview }) => overview.builtFrom === 0,
    );

    assert.deepEqual(summary(page), {
      state: "pending",
      failure: null,
      text: null,
      builtFrom: 0,
      items: 1,
    });
  });
});

describe("Try again while a run is open for another Item of the Topic", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("answers 202, opens no second run and clears the failure marker", async () => {
    const open = await saveAndPublish(instance, "open");

    await saveAndPublish(instance, "other");
    await saveProvider(instance);
    storePage(instance, TOPIC, { builtFrom: [open], failure: "gave-up" });
    queueOverview(instance, open);

    const jobs = overviewJobs(instance);

    assert.equal((await instance.send("POST", `${TOPIC_PATH}/overview`)).status, 202);
    assert.deepEqual(overviewJobs(instance), jobs);
    assert.equal(jobs.length, 1);
    assert.equal(failureOf(instance, TOPIC), null);
  });
});

describe("two Items of one Topic that publish together with an HTTP Provider saved", () => {
  it("sends the Provider one Topic overview request at a time, waits as its Retry-After asks without spending an attempt, also when the Item's input changed during the request, and wakes the Digest job of an Item that gets a caller-sent Digest", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });
    const provider = await retryAfterProvider(instance);
    const { answers } = provider;
    const held = { title: "three", topic: TOPIC, noDigest: true, unsettled: true };

    try {
      await instance.setUp();
      const saved = await instance.send("PUT", "/api/settings/ai", {
        provider: "openai-compatible",
        baseUrl: `${provider.server.url}/v1`,
        model: "offline",
        key: "not-used",
      });
      assert.equal(saved.status, 200);

      await Promise.all([saveAndPublish(instance, "one"), saveAndPublish(instance, "two")]);
      const waiting = await until(
        "both overview jobs wait after the Provider answered them",
        () => waitingOverviews(instance),
        (rows) =>
          rows.length === 2 &&
          rows.every(({ id, next_attempt_at }) => next_attempt_at >= (answers.get(id) ?? Infinity)),
      );

      assert.equal(provider.peak(), 1);
      assert.deepEqual(
        waiting.map(({ attempts }) => attempts),
        [0, 0],
      );
      assert.ok(
        waiting.every(
          ({ id, next_attempt_at }) =>
            next_attempt_at >= (answers.get(id) ?? Infinity) + RETRY_AFTER_MS &&
            next_attempt_at <= Date.now() + RETRY_AFTER_MS,
        ),
        JSON.stringify({ answers: [...answers], waiting }),
      );

      const three = await paste(instance, "three", { ...held, postText: HELD_TEXT });
      await until("the Digest request reaches the Provider", provider.heldRequests, (n) => n === 1);
      const generation = generationOf(instance, three) ?? 0;

      await paste(instance, "three", { ...held, postText: `${HELD_TEXT}, replaced` });
      await until(
        "the replacement of three is published",
        () => generationOf(instance, three) ?? 0,
        (now) => now > generation,
      );
      const released = Date.now();
      provider.release();

      const refused = await until(
        "the Digest job of three waits for the Retry-After",
        () => digestWait(instance, three),
        (wait) => wait !== undefined && wait.next_attempt_at > Date.now() + RETRY_AFTER_MS / 2,
      );

      assert.equal(provider.heldRequests(), 1);
      assert.equal(refused?.attempts, 0);
      assert.ok(
        (refused?.next_attempt_at ?? 0) >= released + RETRY_AFTER_MS,
        JSON.stringify(refused),
      );
      assert.equal(await paste(instance, "three", { title: "Three", topic: TOPIC }), three);
    } finally {
      await instance.close();
      await provider.server.stop();
    }
  });
});
