import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { tagId } from "./accept-fixtures.ts";
import { signedInInstance } from "./instance.ts";
import type { Instance } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { addTag, dueCheck, mergeModel, openMerges, weeklyCheck } from "./merge-model.ts";
import type { Merge, MergeModel } from "./merge-model.ts";
import { seedProposal } from "./proposal-seed.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

describe("the weekly Tag check checks the merges it gets back", () => {
  const fillers = Array.from({ length: 62 }, (_, index) => `filler ${String(index)}`);
  let instance: Instance;
  let model: MergeModel;

  const id = (name: string): number => tagId(instance, name);

  beforeAll(async () => {
    model = await mergeModel();
    instance = await signedInInstance();
    await paste(instance, "one", { title: "One", tags: ["ml", "machine learning", "llm"] });
    await paste(instance, "two", { title: "Two", tags: ["llms", "postgres", "postgresql"] });

    for (const name of fillers) addTag(instance, name);

    await saveProvider(instance, `${model.url}/v1`);
  });

  beforeEach(() => {
    model.script.answer = () => [];
  });

  afterAll(async () => {
    await instance.close();
    await model.stop();
  });

  it("offers no pair that is open or was rejected", async () => {
    seedProposal(
      instance,
      "tag-merge",
      { fromTagId: id("llms"), intoTagId: id("llm") },
      { state: "rejected" },
    );
    seedProposal(instance, "tag-merge", {
      fromTagId: id("ml"),
      intoTagId: id("machine learning"),
    });
    model.script.answer = () => [
      [id("llm"), id("llms")],
      [id("machine learning"), id("ml")],
      [id("postgres"), id("postgresql")],
    ];

    assert.equal(await weeklyCheck(instance), "done");
    assert.deepEqual(openMerges(instance), ["ml > machine learning", "postgres > postgresql"]);

    const tags = instance.database.rows(
      z.object({ id: z.number(), name: z.string() }),
      "select id, name from tags order by id",
    );

    assert.equal(model.asked[0]?.input, JSON.stringify({ tags }));
  });

  it("stores nothing from an answer with an unsent id, a chain, a repeated loser or a self merge", async () => {
    addTag(instance, "postgre sql");
    addTag(instance, "postgres db");

    const [first, second, third] = [id("postgres db"), id("postgre sql"), id("postgresql")];
    const refused: ReadonlyArray<ReadonlyArray<Merge>> = [
      [[first, 999_999]],
      [
        [first, second],
        [second, third],
      ],
      [
        [first, second],
        [first, third],
      ],
      [[first, first]],
    ];
    const open = openMerges(instance);

    await refused.reduce(async (earlier, merges, index) => {
      await earlier;
      model.script.answer = () => merges;
      assert.equal(await weeklyCheck(instance), "failed", `answer ${String(index)}`);
    }, Promise.resolve());

    assert.deepEqual(openMerges(instance), open);
  });

  it("keeps the first 60 merges of a longer answer", async () => {
    const open = openMerges(instance);

    model.script.answer = () => fillers.slice(1).map((name): Merge => [id(name), id("filler 0")]);

    assert.equal(await weeklyCheck(instance), "done");
    assert.equal(openMerges(instance).length, open.length + 60);
    assert.equal(openMerges(instance).includes("filler 61 > filler 0"), false);
  });

  it("drops only the merge whose name changed before the answer was stored", async () => {
    addTag(instance, "pg");
    addTag(instance, "pgsql");

    const open = openMerges(instance);

    model.script.answer = () => {
      const merges: ReadonlyArray<Merge> = [
        [id("pg"), id("postgresql")],
        [id("pgsql"), id("postgresql")],
      ];

      instance.database.exec("update tags set name = 'Pg' where name = 'pg'");
      instance.database.exec("update tags set name = 'Unrelated' where name = 'filler 61'");

      return merges;
    };

    assert.equal(await weeklyCheck(instance), "done");
    assert.deepEqual(openMerges(instance), [...open, "pgsql > postgresql"]);
  });

  it("asks no more once its job has gone stale three times", async () => {
    addTag(instance, "postgres sql");
    model.script.answer = () => {
      instance.database.exec(
        "update ai_tasks set state = 'failed' where kind = 'proposals' and state = 'running'",
      );

      return [];
    };

    const asked = model.asked.length;
    const job = () =>
      instance.database.rows(
        z.object({ state: z.string(), stale_requeues: z.number() }),
        "select state, stale_requeues from jobs where kind = 'proposals' order by id desc limit 1",
      )[0];

    await dueCheck(instance);
    await until(
      "the third stale answer",
      job,
      (now): now is ReturnType<typeof job> => now?.state === "queued" && now.stale_requeues === 3,
    );
    instance.database.exec("update jobs set next_attempt_at = 0 where kind = 'proposals'");
    await nextSweep(instance);
    await until(
      "the job to end",
      job,
      (now): now is ReturnType<typeof job> => now?.state === "done",
    );

    assert.equal(model.asked.length - asked, 3);
  });
});
