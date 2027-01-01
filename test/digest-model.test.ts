import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { MAX_STALE_REQUEUES } from "../src/core/jobs/job-retry.ts";
import { digestInstructions } from "../src/features/digest/core/digest-instructions.ts";
import { fakeAnswer, fakeFailure } from "../tools/sample-instance/fake-claude.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobRow, untilRetried } from "./job-fixtures.ts";
import { jobLoopIdle, saveProvider, tickedAt, until } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { pastedThread, readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";

const POST = "1000000000000001000";

const DIGEST = {
  title: "A Digest of the model",
  topic: "Links",
  tags: ["links"],
  keyPoints: ["One point"],
  keptComments: [replyOf(POST, 1)],
};

const line = (text: string) => ({ comment: replyOf(POST, 1), text });

const ANSWER = {
  ...DIGEST,
  language: "en",
  fromComments: [line("Run the backup."), line("Check the copy.")],
};

const LinesSchema = z.object({ lines: z.string() });

describe("a Digest that the model writes", () => {
  let instance: Instance;
  let model: Listening;
  let whileWriting: () => Promise<void> | void;
  let answer: typeof ANSWER;
  let asked: number;
  let busy: boolean;

  beforeEach(async () => {
    whileWriting = () => {};
    answer = ANSWER;
    asked = 0;
    busy = false;
    model = await fakeModel(async (prompt) => {
      if (prompt.startsWith(digestInstructions("en"))) asked += 1;
      await whileWriting();

      return busy ? fakeFailure(503) : fakeAnswer(answer);
    });
    instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });
    await instance.setUp();
    await saveProvider(instance);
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
    await saveProvider(instance);
    await tickedAt(instance, Date.now() + MINUTE_MS);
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

  it.each([
    ["tr", "tr"],
    [" TR ", "tr"],
    ["zh-Hant", "zh"],
    ["fil", "fil"],
    ["Turkish", null],
    ["", null],
  ])("tells the language of the post when the model says %j", async (language, postLanguage) => {
    answer = { ...ANSWER, language };

    const itemId = await pastedThread(instance, POST);

    await digestOf(itemId);

    const { digestLanguage, postLanguage: told } = await instance.detail(itemId);

    assert.deepEqual([digestLanguage, told], ["en", postLanguage]);

    instance.database.exec("update items set generation = generation + 1 where id = ?", itemId);

    const newer = await instance.detail(itemId);

    assert.deepEqual([newer.digestLanguage, newer.postLanguage], ["en", null]);
  });

  it("does not claim a language for a Digest that a caller sends", async () => {
    const { digestLanguage, postLanguage } = await instance.detail(
      await pastedThread(instance, POST, { digest: DIGEST }),
    );

    assert.deepEqual([digestLanguage, postLanguage], [null, null]);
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
      instance.database.exec(
        "insert into tags (key, name) select 'n' || count(*), 'n' || count(*) from tags",
      );
      instance.database.exec(
        "insert into item_tags (item_id, tag_id) select (select min(id) from items), max(id) from tags",
      );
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

  it("keeps one line from a comment that the model names twice", async () => {
    const itemId = await pastedThread(instance, POST);

    await digestOf(itemId);

    const [stored] = instance.database.rows(
      LinesSchema,
      "select from_comments as lines from digests where item_id = ?",
      itemId,
    );

    assert.deepEqual(JSON.parse(stored?.lines ?? ""), [line("Run the backup.")]);
  });

  it("keeps a comment that is shorter than the line about it, without the line", async () => {
    answer = {
      ...ANSWER,
      fromComments: [line("Says that the linked page settles it. ".repeat(4))],
    };

    const itemId = await pastedThread(instance, POST);
    const digest = await digestOf(itemId);

    assert.deepEqual(
      {
        fromComments: digest?.fromComments,
        kept: instance.database.rowCount(
          "thread_comments",
          `item_id = ${String(itemId)} and kept = 1`,
        ),
      },
      { fromComments: [], kept: 1 },
    );
  });
});
