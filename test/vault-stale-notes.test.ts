import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { accept, propose } from "./accept-fixtures.ts";
import { caseOf } from "./bot-kinds-cases.ts";
import { answeredAs, botInstance, openJobOf } from "./bot-kinds-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, pasteInOrder } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { seedPair } from "./related-fixtures.ts";
import { proposeTopics, topicId } from "./topic-accept-fixtures.ts";

const PASSAGE = "quartz seam";
const QueuedSchema = z.object({ note: z.string() });

const holdsAll = (queued: ReadonlyArray<string>, wanted: ReadonlyArray<string | undefined>) => {
  assert.deepEqual(
    wanted.filter((note) => note === undefined || !queued.includes(note)),
    [],
    queued.join(", "),
  );
};

describe("each change of the library queues the Vault notes that show it", () => {
  let instance: Instance;
  let folder: ReturnType<typeof mkdtempDisposableSync>;
  let first = 0;
  let second = 0;

  const connected = async (library: Instance) => {
    const saved = await library.send("PUT", "/api/settings/obsidian", {
      mode: "folder",
      folder: folder.path,
    });

    assert.equal(saved.status, 200, saved.body);
  };

  beforeAll(async () => {
    folder = mkdtempDisposableSync(`${tmpdir()}/threadsift-stale-`);
    instance = await Instance.start();
    await instance.setUp();
    first = await paste(instance, "first", {
      title: "First",
      topic: "Rocks",
      tags: ["quarz"],
      postText: textHolding(PASSAGE),
    });
    second = await paste(instance, "second", {
      title: "Second",
      topic: "Stones",
      tags: ["quartz"],
    });
    await connected(instance);
  });

  afterAll(async () => {
    await instance.close();
    folder.remove();
  });

  const queuedBy = async (change: () => Promise<number | void>) => {
    instance.database.exec("delete from mirror_notes");
    await change();

    return instance.database
      .rows(QueuedSchema, "select kind || ' ' || subject_key as note from mirror_notes order by 1")
      .map(({ note }) => note);
  };

  const queuedByDigest = (summary: string) =>
    queuedBy(() => paste(instance, "new", { title: "New", topic: "Stones", summary }));

  const month = () =>
    instance.database.rows(
      QueuedSchema,
      "select 'log-month ' || strftime('%Y%m', max(at) / 1000, 'unixepoch') as note from log_entries",
    )[0]?.note;

  it("queues the Item for a new Highlight", async () => {
    const queued = await queuedBy(() => keepPassage(instance, first, PASSAGE));

    holdsAll(queued, [`item ${String(first)}`]);
  });

  it("queues the Item, its Topic, the Items that link to it and the Log for a Digest with a new title", async () => {
    seedPair(instance, second, first, 0, "Both are about stones.");

    const queued = await queuedBy(() =>
      paste(instance, "first", {
        title: "Renamed",
        topic: "Rocks",
        tags: ["quarz"],
        postText: textHolding(PASSAGE),
      }),
    );

    holdsAll(queued, [
      `item ${String(first)}`,
      `item ${String(second)}`,
      `topic ${String(topicId(instance, "Rocks"))}`,
      month(),
    ]);
  });

  it("queues the Item for a Digest that the Grok Bot answers after its page was saved", async () => {
    const digest = caseOf("digest");
    const bot = await botInstance();

    try {
      const owner = await digest.library(bot);

      await connected(bot);

      const job = await openJobOf(bot, { kind: "digest", itemId: owner });
      const sent = await answeredAs(bot, { kindCase: digest, job });

      bot.database.exec("delete from mirror_notes");
      await executeClaimed(bot.core, sent.job);

      assert.equal(bot.database.rowCount("digests", "item_id = ?", owner), 1);
      assert.equal(
        bot.database.rowCount("mirror_notes", "kind = 'item' and subject_key = ?", owner),
        1,
      );
    } finally {
      await bot.close();
    }
  });

  it("queues every Item that a Tag merge renames, and the Log", async () => {
    const queued = await queuedBy(async () => {
      assert.equal((await accept(instance, propose(instance, ["quarz", "quartz"]))).status, 200);
    });

    holdsAll(queued, [`item ${String(first)}`, month()]);
    assert.ok(!queued.includes(`item ${String(second)}`));
  });

  it("queues the moved Items, both Topics, the Index and the Log for a Topic merge", async () => {
    const topics = ["Rocks", "Stones"].map((name) => topicId(instance, name));
    const queued = await queuedBy(async () => {
      const decided = await accept(instance, proposeTopics(instance, ["Rocks", "Stones"]));

      assert.equal(decided.status, 200, decided.body);
    });

    holdsAll(queued, [
      `item ${String(first)}`,
      ...topics.map((topic) => `topic ${String(topic)}`),
      "index 0",
      month(),
    ]);
  });

  it("queues the merged Topic and the Index when the Topic holds no Item any more", async () => {
    await paste(instance, "second", { title: "Second", topic: "Fossils", tags: ["quartz"] });
    await paste(instance, "second", { title: "Second", topic: "Stones", tags: ["quartz"] });

    const empty = topicId(instance, "Fossils");
    const queued = await queuedBy(async () => {
      const decided = await accept(instance, proposeTopics(instance, ["Fossils", "Stones"]));

      assert.equal(decided.status, 200, decided.body);
    });

    holdsAll(queued, [`topic ${String(empty)}`, "index 0"]);
  });

  it("queues the Index for the first Digest of an Item, and not for one that keeps its Topic", async () => {
    assert.ok((await queuedByDigest("First.")).includes("index 0"));
    assert.ok(!(await queuedByDigest("Second.")).includes("index 0"));
  });

  it("queues the Items that link to an Item without a Digest when its page has a new title", async () => {
    const page = { title: "-", noDigest: true } as const;
    const bare = await paste(instance, "bare", { ...page, pageTitle: "One" });

    seedPair(instance, first, bare, 0, "Both are about stones.");

    const queued = await queuedBy(() => paste(instance, "bare", { ...page, pageTitle: "Two" }));

    holdsAll(queued, [`item ${String(first)}`]);
  });

  it("queues the Topic for a Digest with the same title when a Known disagreement rested on the old one", async () => {
    const clash = { title: "Clash", topic: "Metals" };
    const pair = await pasteInOrder(instance, [
      ["clash-one", clash],
      ["clash-two", clash],
    ]);
    const again = (summary: string) =>
      queuedBy(() => paste(instance, "clash-one", { ...clash, summary }));
    const metals = `topic ${String(topicId(instance, "Metals"))}`;

    assert.ok(!(await again("Second.")).includes(metals));
    instance.database.exec(
      "insert into disagreement_pins (low_item_id, high_item_id, low_digest, high_digest, reason, created_at) select low.item_id, high.item_id, low.id, high.id, 'They differ.', 1 from digests as low, digests as high where low.item_id = ? and high.item_id = ?",
      ...pair,
    );
    holdsAll(await again("Third."), [metals]);
  });

  it("queues the Items that link to a deleted Item, its Topic and the Index", async () => {
    const gone = await paste(instance, "gone", { title: "Gone", topic: "Stones" });

    seedPair(instance, second, gone, 0, "Both are about stones.");

    const queued = await queuedBy(async () => {
      assert.equal((await instance.send("DELETE", `/api/items/${String(gone)}`)).status, 204);
    });

    holdsAll(queued, [
      `item ${String(second)}`,
      `topic ${String(topicId(instance, "Stones"))}`,
      "index 0",
    ]);
  });
});
