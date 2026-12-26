import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { entryCount } from "./log-fixtures.ts";
import { pairsOf, seedPair } from "./related-fixtures.ts";
import { firstPickTask, pickJobs } from "./related-pick-tasks.ts";

function openPicks(instance: Instance, itemId: number): number {
  return pickJobs(instance, itemId).filter(({ state }) => state !== "done").length;
}

describe("the pick job opens only when a Provider is saved, once for each Item, and not for an older Digest", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("opens one job after a caller-sent Digest once a Provider is saved, behind the Item's Digest job", async () => {
    const older = await paste(instance, "older", { title: "Before the Provider" });

    await saveProvider(instance);

    const id = await paste(instance, "with", { title: "Quasar lattice" });

    const jobs = instance.database.rows(
      z.object({ id: z.number(), kind: z.string(), state: z.string() }),
      "select id, kind, state from jobs where item_id = ? order by id",
      id,
    );

    assert.deepEqual(
      jobs.map(({ kind }) => kind).filter((kind) => kind !== "topic_overview"),
      ["fetch", "digest", "related_pick"],
    );
    assert.equal(jobs.find(({ kind }) => kind === "digest")?.state, "done");
    assert.deepEqual(pickJobs(instance, older), []);
  });
});

describe("a failed pick leaves the earlier set and the Item untouched and records the refusal", () => {
  let instance: Instance;
  let id: number;
  let other: number;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    id = await paste(instance, "source", { title: "Quasar lattice decoder", tags: ["quasar"] });
    other = await paste(instance, "other", { title: "Quasar lattice", tags: ["quasar"] });
    seedPair(instance, id, other, 0, "An earlier reason");
    await saveProvider(instance);
    id = await paste(instance, "source", { title: "Quasar lattice decoder", tags: ["quasar"] });
  });

  afterAll(() => instance.close());

  it("fails the AI task, keeps the set, leaves the Item ready and writes no related entry", async () => {
    const task = await firstPickTask(instance, id);

    assert.equal(task.state, "failed");
    assert.equal(task.refusal, "unreachable");
    assert.deepEqual(pairsOf(instance, id), [
      { item_id: id, related_id: other, position: 0, reason: "An earlier reason" },
    ]);
    assert.equal((await instance.settledItem(id)).status, "ready");
    assert.equal(openPicks(instance, id), 1);
    assert.equal((await instance.detail(id)).relatedPending, true);
    assert.equal((await instance.detail(other)).relatedPending, false);
    assert.equal(entryCount(instance, "related"), 0);
  });

  it("removes another Item's link to a changed Digest and queues no pick for that Item", async () => {
    seedPair(instance, other, id, 0, "A link to the source");

    await paste(instance, "source", { title: "Pulsar timing", tags: ["quasar"] });
    await until(
      "the changed Digest is stored",
      () =>
        instance.database.count("select count(*) as n from digests where title = 'Pulsar timing'"),
      (stored) => stored === 1,
    );

    assert.deepEqual(pairsOf(instance, other), []);
    assert.deepEqual(pickJobs(instance, other), []);
  });
});
