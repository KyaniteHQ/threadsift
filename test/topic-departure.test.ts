import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { deleteItem, paste, saveProvider, until } from "./library-fixtures.ts";
import { overviewJobs, overviewOf, storePage } from "./topic-fixtures.ts";

describe("an Item that leaves its Topic", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("leaves the overview alone when the overview was not made from it", async () => {
    const kept = await paste(instance, "unused-kept", { title: "Kept", topic: "Unused" });

    storePage(instance, "Unused", { builtFrom: "all", overview: `Matters [${String(kept)}]` });

    const before = await overviewOf(instance, "unused");
    const later = await paste(instance, "unused-later", { title: "Later", topic: "Unused" });

    await deleteItem(instance, later);
    assert.deepEqual(await overviewOf(instance, "unused"), before);
  });

  it("clears a failed run when the only Item that the overview lacks leaves", async () => {
    await paste(instance, "failed-kept", { title: "Kept", topic: "Failed" });
    storePage(instance, "Failed", { builtFrom: "all", failure: "gave-up" });

    const first = await paste(instance, "failed-first", { title: "First", topic: "Failed" });
    const last = await paste(instance, "failed-last", { title: "Last", topic: "Failed" });

    await deleteItem(instance, first);
    assert.equal((await overviewOf(instance, "failed")).state, "failed");
    await deleteItem(instance, last);

    const { state, text } = await overviewOf(instance, "failed");

    assert.deepEqual([state, text], ["idle", "An overview."]);
  });

  it("clears the overview and opens a run when the overview was made from it", async () => {
    await paste(instance, "built-kept", { title: "Kept", topic: "Built" });

    const used = await paste(instance, "built-used", { title: "Used", topic: "Built" });

    storePage(instance, "Built", { builtFrom: "all", overview: `Matters [${String(used)}]` });
    await saveProvider(instance);

    const before = overviewJobs(instance).length;

    await deleteItem(instance, used);
    assert.equal(
      instance.database.count(
        "select count(*) as n from topic_pages join topics on topics.id = topic_pages.topic_id where topics.key = 'built' and overview is not null",
      ),
      0,
    );
    assert.equal(overviewJobs(instance).length, before + 1);
  });

  it("counts no Item as covered by an overview that is gone, so that Write overview works", async () => {
    await paste(instance, "lost", { title: "Lost", topic: "Lost" });
    storePage(instance, "Lost", { builtFrom: "all", overview: null });

    const page = await instance.read("GET", "/api/topics/lost", TopicPageSchema);

    assert.equal(page.overview.builtFrom, 0);
    assert.equal((await instance.send("POST", "/api/topics/lost/overview")).status, 202);
    assert.ok(
      await until(
        "a model was asked",
        () =>
          instance.database.rowCount(
            "ai_tasks",
            "kind = 'topic_overview' and job_id in (select jobs.id from jobs join topics on topics.id = jobs.topic_id where topics.key = 'lost')",
          ),
        (asked) => asked > 0,
      ),
    );
  });
});
