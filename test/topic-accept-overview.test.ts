import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import {
  OverviewRetryResponseSchema,
  TopicPageSchema,
} from "../src/core/contract/topic-overview-contract.ts";
import { enqueueOverviewsOf } from "../src/features/wiki/core/topic-departure.ts";
import { accept } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import {
  jobTopics,
  overviewJobs,
  pasteTopics,
  queueOverview,
  storePage,
} from "./overview-gap-fixtures.ts";
import { proposeTopics, topicId } from "./topic-accept-fixtures.ts";

const IdSchema = z.object({ id: z.number() });

interface Library {
  readonly instance: Instance;
  readonly loserItems: readonly [number, number];
  readonly survivorItems: readonly [number, number];
}

const withLibrary = async (
  { provider }: Readonly<{ provider: boolean }>,
  run: (library: Library) => Promise<void>,
): Promise<void> => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const { Loser: [loserOwner, loserOther] = [], Survivor: [survivorOwner, survivorOther] = [] } =
      await pasteTopics(instance, { Loser: ["l1", "l2"], Survivor: ["s1", "s2"] });

    assert.ok(
      loserOwner !== undefined &&
        loserOther !== undefined &&
        survivorOwner !== undefined &&
        survivorOther !== undefined,
    );

    if (provider) await saveProvider(instance);

    await run({
      instance,
      loserItems: [loserOwner, loserOther],
      survivorItems: [survivorOwner, survivorOther],
    });
  } finally {
    await instance.close();
  }
};

describe("the closing writes of a Topic merge make one attempt to open an overview run for the survivor", () => {
  it("opens a topic_overview job for the survivor when a Provider is saved and no job is open", () =>
    withLibrary({ provider: true }, async ({ instance }) => {
      assert.equal(
        (await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]))).status,
        200,
      );
      assert.deepEqual(jobTopics(instance), ["Survivor"]);
      await until(
        "a topic_overview job has spent an attempt",
        () =>
          instance.database.count(
            "select max(attempts) as n from jobs where kind = 'topic_overview'",
          ),
        (attempts) => attempts > 0,
      );
    }));

  for (const state of ["queued", "running"] as const) {
    it(`removes the ${state} job of the merged-away Topic and opens one job for the survivor`, () =>
      withLibrary({ provider: true }, async ({ instance, loserItems }) => {
        queueOverview(instance, loserItems[0], state);

        const [mergedAway] = overviewJobs(instance);

        assert.equal(
          (await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]))).status,
          200,
        );

        const [opened, ...others] = overviewJobs(instance);

        assert.deepEqual(
          [opened?.topic_id, others, opened?.id === mergedAway?.id],
          [topicId(instance, "Survivor"), [], false],
        );
      }));
  }

  for (const provider of [false, true]) {
    it(`keeps the survivor's open job, removes the merged-away Topic's job and adds none, ${provider ? "with a Provider saved" : "with no Provider saved"}`, () =>
      withLibrary({ provider }, async ({ instance, loserItems, survivorItems }) => {
        queueOverview(instance, loserItems[1]);
        queueOverview(instance, survivorItems[1]);

        const [, survivorJob] = overviewJobs(instance);

        assert.equal(
          (await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]))).status,
          200,
        );
        assert.equal(
          instance.database.count("select count(*) as n from topics where name = 'Loser'"),
          0,
        );
        assert.deepEqual(
          overviewJobs(instance).map(({ id, topic_id: topic }) => [id, topic]),
          [[survivorJob?.id, topicId(instance, "Survivor")]],
        );
      }));
  }

  it("opens nothing with no Provider saved, and the survivor page lists every Item as not in the overview yet", () =>
    withLibrary({ provider: false }, async ({ instance, survivorItems }) => {
      assert.equal(
        (await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]))).status,
        200,
      );
      assert.deepEqual(jobTopics(instance), []);

      const page = await instance.read("GET", "/api/topics/loser", TopicPageSchema);

      assert.deepEqual(
        [
          page.topic.name,
          page.items.length,
          page.items.every(({ inOverview }) => !inOverview),
          page.overview.provider,
        ],
        ["Survivor", survivorItems.length + 2, true, false],
      );
    }));
});

describe("the overview a merge leaves behind", () => {
  it("is the survivor's own, with every moved Item uncovered", () =>
    withLibrary({ provider: false }, async ({ instance, survivorItems }) => {
      const [covered] = survivorItems;

      storePage(instance, "Survivor", { builtFrom: [covered], overview: "About it." });
      assert.equal(
        (await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]))).status,
        200,
      );

      const page = await instance.read("GET", "/api/topics/survivor", TopicPageSchema);

      assert.deepEqual([page.overview.text, page.overview.builtFrom], ["About it.", 1]);
      assert.deepEqual(
        page.items.filter(({ inOverview }) => inOverview).map(({ id }) => id),
        [covered],
      );
      assert.equal(
        instance.database.rows(IdSchema, "select topic_id as id from topic_pages").length,
        1,
      );
    }));
});

const TopicIdSchema = z.object({ topic_id: z.number().nullable() });

describe("the address of a merged-away Topic opens the Topic it was merged into", () => {
  let instance: Instance;
  let gamma = 0;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await pasteTopics(instance, {
      ML: ["ml"],
      "Machine learning": ["machine-learning"],
      "Artificial intelligence": ["ai"],
    });
    gamma = topicId(instance, "Artificial intelligence");
    assert.equal(
      (await accept(instance, proposeTopics(instance, ["ML", "Machine learning"]))).status,
      200,
    );
  });

  after(() => instance.close());

  it("answers the survivor's page with the survivor's key for the old key in any spelling", async () => {
    const pages = await Promise.all(
      ["ml", "ML", "Ml"].map((spelling) =>
        instance.read("GET", `/api/topics/${spelling}`, TopicPageSchema),
      ),
    );

    assert.deepEqual(
      pages.map((page) => [page.topic.key, page.topic.name, page.items.length]),
      Array.from({ length: 3 }, () => ["machine learning", "Machine learning", 2]),
    );
  });

  it("answers 404 on both routes for a key that no Topic and no Pin has", async () => {
    assert.equal((await instance.send("GET", "/api/topics/nothing")).status, 404);
    assert.equal((await instance.send("POST", "/api/topics/nothing/overview")).status, 404);
  });

  describe("after both merges", () => {
    before(async () => {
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

    it("runs Try again on the survivor for the old key", async () => {
      assert.equal(
        (await instance.read("GET", "/api/topics/ml", TopicPageSchema)).topic.key,
        "artificial intelligence",
      );
      await saveProvider(instance);

      const answer = await instance.send("POST", "/api/topics/ml/overview");

      assert.equal(answer.status, 202);
      assert.equal(
        OverviewRetryResponseSchema.parse(JSON.parse(answer.body)).overview.provider,
        true,
      );
      assert.deepEqual(
        instance.database
          .rows(TopicIdSchema, "select topic_id from jobs where kind = 'topic_overview'")
          .map(({ topic_id: topic }) => topic),
        [gamma],
      );
      assert.equal(instance.database.count("select count(*) as n from topics where key = 'ml'"), 0);
    });
  });
});

const FailureLineSchema = z.object({
  event: z.literal("jobs-not-queued"),
  itemId: z.number(),
  databaseCode: z.string(),
  error: z.string(),
});

describe("a failed lookup of the open overview jobs of an Item", () => {
  it("is reported with the database code of its cause, and the caller goes on", async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      instance.database.script("drop table jobs");

      const logged = t.mock.method(console, "error", () => {});

      await enqueueOverviewsOf(instance.core, 1);

      assert.deepEqual(
        logged.mock.calls.map(({ arguments: [line] }) =>
          FailureLineSchema.parse(JSON.parse(String(line))),
        ),
        [{ event: "jobs-not-queued", itemId: 1, databaseCode: "1", error: "DrizzleQueryError" }],
      );
    } finally {
      await instance.close();
    }
  });
});
