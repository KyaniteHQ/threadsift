import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { chatModel } from "./chat-model.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { hopThreadOf, toolsOf, withoutComments } from "./one-hop-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";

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
  let outside: Awaited<ReturnType<typeof outsideServer>>;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    model = await chatModel(() => DIGEST);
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

  it("keeps a comment once that the model names twice, and hands the overview of its Topic to the queue", async () => {
    instance.database.exec("insert into topics (id, key, name) values (9, 'links', 'Links')");
    instance.database.exec(
      "insert into jobs (id, kind, topic_id, state, next_attempt_at) values (900, 'topic_overview', 9, 'queued', 9000000000000)",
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
