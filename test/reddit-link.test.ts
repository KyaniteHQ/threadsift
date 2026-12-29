import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { runJob } from "../src/core/compose/jobs.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { oldRedditItem, oldRedditThread, redditAddressOf } from "./old-reddit-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { refreshed } from "./refresh-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";

const EMBED = {
  title: "  A   thread ",
  author_name: "ada",
  html: '<a href="https://example.com/r/other/">x</a><a href="https://www.reddit.com/r/notes/comments/1/">r/notes</a>',
};

const PAGE = { title: "A page", markdown: "The text of a post, and what others said below it." };

const SENT: Readonly<Record<string, Readonly<Record<string, Json>>>> = {
  "a captured page": { page: PAGE },
  "a thread": { content: "[]" },
  "a thread in parts, as an older Extension sends it": { content: ["[]", "[]"], fill: true },
};

const RefusalSchema = z.object({ code: z.string() });

const JobIdSchema = z.object({ id: z.number() });

const leftPage = ({ database }: Readonly<Instance>, id: number, address: string) => {
  database.exec(
    "insert into pending_pages (item_id, address, page) values (?, ?, ?)",
    id,
    address,
    JSON.stringify(PAGE),
  );
};

describe("a Reddit link", () => {
  let instance: Instance;
  let reddit: Awaited<ReturnType<typeof outsideServer>>;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    reddit = await outsideServer(() => Response.json(EMBED));
    vi.spyOn(instance.core.network, "get").mockImplementation(reddit.network.get);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
    await reddit.stop();
  });

  it.each(Object.entries(SENT))("is refused when it comes with %s", async (_, sent) => {
    const url = redditAddressOf("sent1");
    const { status, body } = await instance.send("POST", "/api/items", { url, ...sent });

    assert.equal(status, 400, body);
    assert.equal(RefusalSchema.parse(JSON.parse(body)).code, "unsupported-reddit");
    assert.equal(await instance.itemTotal(), 0);
  });

  it("becomes an Item with the title, author and community from the embed service, and no text", async () => {
    const answer = await instance.send("POST", "/api/items", { url: redditAddressOf("link1") });

    assert.equal(answer.status, 201, answer.body);

    const { status, title, author, community, postText, comments } = await instance
      .settledItem(1)
      .then(() => instance.detail(1));

    assert.deepEqual(
      { status, title, author, community, postText, nodes: comments.nodes },
      {
        status: "ready",
        title: "A thread",
        author: "ada",
        community: "notes",
        postText: null,
        nodes: [],
      },
    );
    assert.deepEqual(
      reddit.asked.map(({ url }) => new URL(url).pathname),
      ["/oembed"],
    );
  });

  it("whose captured page or turn an older version left waiting ends with its title and no text", async () => {
    const { database, core } = instance;
    const address = redditAddressOf("waiting1");
    const id = oldRedditItem(instance, "waiting1");

    database.exec("update items set title = null, fetched_at = null, fetch_result = null");
    leftPage(instance, id, address);
    database.exec(
      "insert into jobs (kind, item_id, address, state, wait_reason, next_attempt_at, attempts, stale_requeues) values ('fetch', ?, ?, 'queued', 'reddit-limit', 1, 0, 0)",
      id,
      address,
    );

    const [job] = database.rows(JobIdSchema, "select id from jobs");

    await runJob(core, job?.id ?? 0);

    const { status, title, postText } = await instance.detail(id);

    assert.deepEqual([status, title, postText], ["ready", "A thread", null]);
    assert.equal(database.rowCount("pending_pages"), 0);
    assert.equal(database.rowCount("jobs", "state <> 'done'"), 0);
  });

  it("keeps the thread that an older version saved, with its link, also when it is read again and restored", async (t) => {
    const postLink = "https://example.com/target";
    const id = oldRedditThread(instance, "kept1", {
      text: "The saved words.",
      reply: "A saved reply.",
      postLink,
    });
    const waiting = oldRedditItem(instance, "waiting2");

    leftPage(instance, waiting, redditAddressOf("waiting2"));
    await refreshed(instance, id, redditAddressOf("kept1"));

    const target = await fresh(t);

    await restoredVersion(target, await exportedZip(instance));

    for (const holder of [instance, target]) {
      const { postText, link, comments } = await holder.detail(id);

      assert.deepEqual([postText, link, comments.nodes.length], ["The saved words.", postLink, 1]);
      assert.equal(holder.database.rowCount("pending_pages", "item_id = ?", waiting), 1);
    }
  });
});
