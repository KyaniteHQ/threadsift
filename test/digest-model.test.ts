import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { MAX_STALE_REQUEUES } from "../src/core/jobs/job-retry.ts";
import { DIGEST_INSTRUCTIONS } from "../src/features/digest/core/digest-prompt.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { chatModel } from "./chat-model.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobRow, untilRetried } from "./job-fixtures.ts";
import { jobLoopIdle, saveProvider, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";
import { pastedThread, readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";

const POST = "1000000000000001000";

const DIGEST = {
  title: "A Digest of the model",
  topic: "Links",
  tags: ["links"],
  summary: "What the page says.",
  keyPoints: ["One point"],
  keptComments: [replyOf(POST, 1), replyOf(POST, 1)],
};

const TaskSchema = z.object({ result: z.string() });

describe("a Digest that the model writes", () => {
  let instance: Instance;
  let model: Listening;
  let whileWriting: () => Promise<void> | void;
  let asked: number;
  let busy: boolean;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    whileWriting = () => {};
    asked = 0;
    busy = false;
    model = await chatModel(async ({ instructions }) => {
      if (instructions.startsWith(DIGEST_INSTRUCTIONS)) asked += 1;
      await whileWriting();

      return busy ? null : DIGEST;
    });
    await saveProvider(instance, `${model.url}/v1`);
  });

  afterEach(async () => {
    await instance.close();
    await model.stop();
  });

  const digestOf = (id: number) =>
    until(
      `Item ${String(id)} has a Digest`,
      async () => (await instance.detail(id)).digest,
      (digest) => digest !== null,
    );

  const titlesOf = (id: number) =>
    instance.database
      .rows(z.object({ title: z.string() }), "select title from digests where item_id = ?", id)
      .map(({ title }) => title);

  it("asks a busy Provider three times, and only then says that it is down", async () => {
    const itemId = await pastedThread(instance, POST, { digest: DIGEST });

    await jobLoopIdle(instance);
    instance.database.exec("delete from digests where item_id = ?", itemId);
    busy = true;

    const states = [];

    for (const attempts of [0, 1, 2]) {
      const job = await openJobOfKind(instance, {
        kind: "digest",
        itemId,
        attempts,
        attemptGeneration: generationOf(instance, itemId),
      });

      await executeClaimed(instance.core, job);

      const { state, attempts: made } = jobRow(instance, job.id);

      states.push([
        state,
        made,
        instance.database.rowCount(
          "items",
          `id = ${String(itemId)} and digest_marker = 'provider-down'`,
        ),
      ]);
    }

    assert.deepEqual(states, [
      ["queued", 1, 0],
      ["queued", 2, 0],
      ["done", 3, 1],
    ]);
  });

  it("waits as long as a busy Provider asks for, which counts as no attempt", async () => {
    const provider = await listening(() =>
      Response.json({}, { status: 503, headers: { "retry-after": "600" } }),
    );

    try {
      await saveProvider(instance, `${provider.url}/v1`);

      const started = Date.now();
      const itemId = await pastedThread(instance, POST);
      const [job] = await until(
        "the Digest job waits",
        () =>
          instance.database.rows(
            z.object({ due: z.number(), attempts: z.number() }),
            "select next_attempt_at as due, attempts from jobs where kind = 'digest' and state = 'queued' and item_id = ? and next_attempt_at > ?",
            itemId,
            Date.now() + MINUTE_MS,
          ),
        (jobs) => jobs.length > 0,
      );

      assert.ok(job !== undefined);
      assert.ok(job.due >= started + 10 * MINUTE_MS && job.due <= Date.now() + 10 * MINUTE_MS);
      assert.equal(job.attempts, 0);
    } finally {
      await provider.stop();
    }
  });

  it("is not asked for when the caller sent one with the post", async () => {
    const itemId = await pastedThread(instance, POST, { digest: DIGEST });

    await jobLoopIdle(instance);
    assert.deepEqual([titlesOf(itemId), asked], [[DIGEST.title], 0]);
  });

  it("clears what was said about a refused key when the next key works", async () => {
    const itemId = await pastedThread(instance, POST);

    await digestOf(itemId);
    instance.database.exec(
      "update items set generation = generation + 1, digest_marker = 'key-refused' where id = ?",
      itemId,
    );
    instance.database.exec(
      "update threads set generation = generation + 1 where item_id = ?",
      itemId,
    );
    await saveProvider(instance, `${model.url}/v1`);
    await until(
      "the Digest is written again",
      () =>
        instance.database.rowCount(
          "digests",
          "item_id = ? and generation = (select generation from items where id = item_id)",
          itemId,
        ),
      (current) => current === 1,
    );
    assert.equal(
      instance.database.rowCount("items", "id = ? and digest_marker is null", itemId),
      1,
    );
  });

  it("says how many comments it was sent, not how many it kept", async () => {
    const id = await readerOf(() => instance).paste(POST, { content: threadOf(POST) });
    const digest = await digestOf(id);

    assert.equal(digest?.commentsRead, 3);
  });

  it("gives way to a Digest that a caller sends meanwhile", async () => {
    const sent = { ...DIGEST, title: "A Digest of the caller", keptComments: [] };

    whileWriting = async () => {
      whileWriting = () => {};
      await pastedThread(instance, POST, { digest: sent });
    };

    const itemId = await pastedThread(instance, POST);

    await jobLoopIdle(instance);
    assert.deepEqual(titlesOf(itemId), [sent.title]);
  });

  it("is saved in the end although the Topics change each time while it is written", async () => {
    whileWriting = () => {
      instance.database.exec("update catalog_version set version = version + 1");
    };

    const itemId = await pastedThread(instance, POST);

    await untilRetried(
      instance,
      "digest",
      "the Item has a Digest",
      () => Promise.resolve(titlesOf(itemId)),
      ({ length }) => length === 1,
    );
    assert.equal(asked, MAX_STALE_REQUEUES + 1);
  });

  it("keeps a comment once that the model names twice", async () => {
    const itemId = await pastedThread(instance, POST);

    await digestOf(itemId);

    const [task] = instance.database.rows(
      TaskSchema,
      "select result from ai_tasks where kind = 'digest' and item_id = ?",
      itemId,
    );

    assert.deepEqual(
      z.object({ keptComments: z.array(z.string()) }).parse(JSON.parse(task?.result ?? "")),
      { keptComments: [replyOf(POST, 1)] },
    );
  });
});
