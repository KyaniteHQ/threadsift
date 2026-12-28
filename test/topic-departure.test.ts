import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { commit } from "../src/core/library-hold/change.ts";
import { postDataWithdrawn } from "../src/features/x/core/x-check-withdraw.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { gapRows, overviewJobs, proposeGap, storePage } from "./overview-gap-fixtures.ts";

const AddressSchema = z.object({ address: z.string() });

describe("an Item that leaves its Topic", () => {
  let instance: Instance;

  const overviewOf = async (key: string) =>
    (await instance.read("GET", `/api/topics/${key}`, TopicPageSchema)).overview;

  const deleted = async (id: number) => {
    assert.equal((await instance.send("DELETE", `/api/items/${String(id)}`)).status, 204);
  };

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("leaves the overview alone when the overview was not made from it", async () => {
    const kept = await paste(instance, "unused-kept", { title: "Kept", topic: "Unused" });

    storePage(instance, "Unused", { builtFrom: "all", overview: `Matters [${String(kept)}]` });

    const before = await overviewOf("unused");
    const later = await paste(instance, "unused-later", { title: "Later", topic: "Unused" });

    await deleted(later);
    assert.deepEqual(await overviewOf("unused"), before);
  });

  it("clears a failed run when the only Item that the overview lacks leaves", async () => {
    await paste(instance, "failed-kept", { title: "Kept", topic: "Failed" });
    storePage(instance, "Failed", { builtFrom: "all", failure: "gave-up" });

    const first = await paste(instance, "failed-first", { title: "First", topic: "Failed" });
    const last = await paste(instance, "failed-last", { title: "Last", topic: "Failed" });

    await deleted(first);
    assert.equal((await overviewOf("failed")).failure, "gave-up");
    await deleted(last);

    const { failure, text } = await overviewOf("failed");

    assert.deepEqual([failure, text], [null, "An overview."]);
  });

  it("keeps a rejected overview Proposal when X withdraws a post of the Topic", async () => {
    await paste(instance, "rejected-a", { title: "A", topic: "Rejected" });

    const withdrawn = await paste(instance, "rejected-b", {
      title: "B",
      topic: "Rejected",
      url: "https://withdrawn.test/b",
    });

    proposeGap(instance, "Rejected", "rejected");

    const rejected = gapRows(instance);
    const [row] = instance.database.rows(
      AddressSchema,
      "select original_url as address from items where id = ?",
      withdrawn,
    );

    assert.ok(row !== undefined && rejected.length === 1);
    await commit(
      instance.core.db,
      postDataWithdrawn(
        instance.core.db,
        withdrawn,
        { kind: "refresh", address: row.address, revision: 1 },
        Date.now(),
      ),
    );
    assert.deepEqual(gapRows(instance), rejected);
  });

  it("clears the overview and opens a run when the overview was made from it", async () => {
    await paste(instance, "built-kept", { title: "Kept", topic: "Built" });

    const used = await paste(instance, "built-used", { title: "Used", topic: "Built" });

    storePage(instance, "Built", { builtFrom: "all", overview: `Matters [${String(used)}]` });
    await saveProvider(instance);

    const before = overviewJobs(instance).length;

    await deleted(used);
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
    assert.deepEqual(
      page.items.map(({ inOverview }) => inOverview),
      [false],
    );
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
