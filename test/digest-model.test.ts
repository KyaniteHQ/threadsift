import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { MAX_STALE_REQUEUES } from "../src/core/jobs/job-retry.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { hoppedPage } from "../src/features/digest/core/digest-hop.ts";
import { digestInput } from "../src/features/digest/core/digest-input.ts";
import { DIGEST_INSTRUCTIONS } from "../src/features/digest/core/digest-prompt.ts";
import { claimedNew, openJobOfKind } from "./bot-task-fixtures.ts";
import { chatModel } from "./chat-model.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobRow, untilRetried } from "./job-fixtures.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";
import { hopThreadOf, toolsOf, withoutComments } from "./one-hop-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const LINKED = "https://example.com/linked";

const LINKED_PAGE = `<!doctype html><title>The linked page</title><article>${"<p>What the page behind the link says about backups.</p>".repeat(20)}</article>`;

const DIGEST = {
  title: "A Digest of the model",
  topic: "Links",
  tags: ["links"],
  summary: "What the page says.",
  keyPoints: ["One point"],
  keptComments: ["c1", "c1"],
};

const TaskSchema = z.object({ result: z.string() });

describe("a Digest that the model writes", () => {
  let instance: Instance;
  let model: Listening;
  let whileWriting: () => Promise<void> | void;
  let asked: number;
  let busy: boolean;
  let outside: Awaited<ReturnType<typeof outsideServer>>;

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
    outside = await outsideServer(
      () => new Response(LINKED_PAGE, { headers: { "content-type": "text/html" } }),
    );
    vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);
    await saveProvider(instance, `${model.url}/v1`);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
    await model.stop();
    await outside.stop();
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

  const jobLoopIdle = () =>
    until(
      "no job is left that the job loop could run now",
      () =>
        instance.database.rowCount(
          "jobs",
          `state = 'running' or (state = 'queued' and next_attempt_at <= ${String(Date.now())})`,
        ),
      (due) => due === 0,
    );

  it("asks a busy Provider three times, and only then says that it is down", async () => {
    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model7"),
      hopThreadOf("model7", { selftext: "Text." }),
      DIGEST,
    );

    await jobLoopIdle();
    instance.database.exec("delete from digests where item_id = ?", item.id);
    busy = true;

    const states = [];

    for (const attempts of [0, 1, 2]) {
      const job = await openJobOfKind(instance, {
        kind: "digest",
        itemId: item.id,
        attempts,
        attemptGeneration: generationOf(instance, item.id),
      });

      await executeClaimed(instance.core, job);

      const { state, attempts: made } = jobRow(instance, job.id);

      states.push([
        state,
        made,
        instance.database.rowCount(
          "items",
          `id = ${String(item.id)} and digest_marker = 'provider-down'`,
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
      const { item } = await toolsOf(instance).paste(
        redditAddressOf("model8"),
        hopThreadOf("model8", { selftext: "Text." }),
      );
      const [job] = await until(
        "the Digest job waits",
        () =>
          instance.database.rows(
            z.object({ due: z.number(), attempts: z.number() }),
            "select next_attempt_at as due, attempts from jobs where kind = 'digest' and state = 'queued' and item_id = ? and next_attempt_at > ?",
            item.id,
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

  it("covers the linked page of a post that has no text and no comments of its own", async () => {
    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model1"),
      withoutComments("model1", { url: LINKED }),
    );

    assert.equal((await digestOf(item.id))?.summary, DIGEST.summary);
    assert.deepEqual(
      outside.asked.map(({ url }) => url),
      [LINKED],
    );
  });

  it("clears what was said about a refused key when the next key works", async () => {
    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model3"),
      hopThreadOf("model3", { selftext: "Text." }),
    );

    await digestOf(item.id);
    instance.database.exec(
      "update items set generation = generation + 1, digest_marker = 'key-refused' where id = ?",
      item.id,
    );
    instance.database.exec(
      "update threads set generation = generation + 1 where item_id = ?",
      item.id,
    );
    await saveProvider(instance, `${model.url}/v1`);
    await until(
      "the Digest is written again",
      () =>
        instance.database.rowCount(
          "digests",
          "item_id = ? and generation = (select generation from items where id = item_id)",
          item.id,
        ),
      (current) => current === 1,
    );
    assert.equal(
      instance.database.rowCount("items", "id = ? and digest_marker is null", item.id),
      1,
    );
  });

  it("says how many comments it was sent, not how many it kept", async () => {
    const { item } = await toolsOf(instance).paste(redditAddressOf("model4"), threadOf("model4"));
    const digest = await digestOf(item.id);

    assert.equal(digest?.commentsRead, 3);
  });

  it("gives way to a Digest that a caller sends meanwhile", async () => {
    const content = hopThreadOf("model5", { selftext: "Text." });
    const url = redditAddressOf("model5");
    const sent = { ...DIGEST, title: "A Digest of the caller", keptComments: [] };

    whileWriting = async () => {
      whileWriting = () => {};
      await toolsOf(instance).paste(url, content, sent);
    };

    const { item } = await toolsOf(instance).paste(url, content);

    await jobLoopIdle();
    assert.deepEqual(titlesOf(item.id), [sent.title]);
  });

  it("is saved in the end although the Topics change each time while it is written", async () => {
    whileWriting = () => {
      instance.database.exec("update catalog_version set version = version + 1");
    };

    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model6"),
      hopThreadOf("model6", { selftext: "Text." }),
    );

    await untilRetried(
      instance,
      "digest",
      "the Item has a Digest",
      () => Promise.resolve(titlesOf(item.id)),
      ({ length }) => length === 1,
    );
    assert.equal(asked, MAX_STALE_REQUEUES + 1);
  });

  it("waits for a linked page that answers slowly over several redirects", async () => {
    const answers = [
      () => Response.redirect("https://example.com/second", 302),
      () => Response.redirect(LINKED, 302),
      () => new Response(LINKED_PAGE, { headers: { "content-type": "text/html" } }),
    ];
    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model7"),
      hopThreadOf("model7", { selftext: "Text.", url: "https://example.com/first" }),
      DIGEST,
    );

    await jobLoopIdle();

    const [input] = await digestInput(instance.core.db, item.id);

    assert.ok(input !== undefined);

    const network = vi.spyOn(instance.core.network, "get");

    network.mockImplementation(async (_url, signal) => {
      await new Promise((resolve, reject) => {
        setTimeout(resolve, 6000);
        signal.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });

      return networkResponseOf(wireResponseOf(answers.shift()?.() ?? new Response(null)));
    });

    const job = await claimedNew(instance, { kind: "digest", itemId: item.id });
    const reading: Array<ReturnType<typeof hoppedPage>> = [];

    await withSteppedClock(async (step) => {
      reading.push(hoppedPage(instance.core, job, input));

      for (let requests = 1; requests <= 3; requests += 1) {
        while (network.mock.calls.length < requests) await setImmediate();

        await step(6000);
      }
    });

    const [hopped] = await Promise.all(reading);

    assert.ok(hopped !== undefined && "page" in hopped);
    assert.equal(hopped.page?.title, "The linked page");
  });

  it("keeps a comment once that the model names twice, and hands the overview of its Topic to the queue", async () => {
    instance.database.exec("insert into topics (id, key, name) values (9, 'links', 'Links')");
    instance.database.exec(
      "insert into jobs (id, kind, topic_id, state, next_attempt_at, attempts, stale_requeues) values (900, 'topic_overview', 9, 'queued', 9000000000000, 0, 0)",
    );

    const sent = vi.spyOn(instance.core.jobs, "enqueue");
    const { item } = await toolsOf(instance).paste(
      redditAddressOf("model2"),
      hopThreadOf("model2", { selftext: "Text." }),
    );

    await digestOf(item.id);

    const [task] = instance.database.rows(
      TaskSchema,
      "select result from ai_tasks where kind = 'digest' and item_id = ?",
      item.id,
    );

    assert.deepEqual(
      z.object({ keptComments: z.array(z.string()) }).parse(JSON.parse(task?.result ?? "")),
      { keptComments: ["c1"] },
    );
    await vi.waitFor(() => {
      assert.ok(sent.mock.calls.some(([ids, delay]) => delay === 0 && ids.includes(900)));
    });
  });
});
