import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { aheadThread, exportedZip, libraryAhead } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { FACT, redditAddressOf } from "./reader-thread-fixtures.ts";
import { folderMirror, restoreLibrary, restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, itemNotesOf, withRecordLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const ListedSchema = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      summary: z.unknown(),
      tags: z.unknown(),
      commentCount: z.unknown(),
    }),
  ),
});

describe("a Restore of a library whose Digest is ahead of its Item", () => {
  it("Restore with a Digest ahead of its Item", async (t) => {
    const own = await Instance.start();
    t.after(() => own.close());
    await own.setUp();

    const { id, articleId } = await libraryAhead(own);
    const url = redditAddressOf("q7");
    const articleUrl = "https://ahead.invalid/article";
    const aheadOf = (itemId: number) =>
      own.database.count("select generation + 1 as n from items where id = ?", itemId);
    const ahead = aheadOf(id);
    const articleAhead = aheadOf(articleId);

    const raised = (lines: ReadonlyArray<string>) =>
      lines.map((line) => {
        const row = z.looseObject({ item_id: z.number() }).parse(JSON.parse(line));
        return [id, articleId].includes(row.item_id)
          ? JSON.stringify({ ...row, generation: aheadOf(row.item_id) })
          : line;
      });
    const exported = await entriesOf(await exportedZip(own));
    const zipped = ["threads", "thread_comments", "digests"].reduce<Entries>(
      (changed, table) => withRecordLines(changed, table, raised),
      exported,
    );

    const target = await Instance.start({ secretKey: SECRET_KEY });
    t.after(() => target.close());
    await target.setUp();
    await saveProvider(target);
    await startedRestore(target, zipOf(zipped));
    const done = await restoredDone(target);

    assert.equal(done.restored["items"], 2);
    assert.equal(done.restored["threads"], 1);
    assert.equal(done.restored["thread_comments"], 2);
    assert.equal(done.restored["digests"], 2);
    assert.deepEqual(
      Object.entries(done.dropped).filter(([, count]) => count > 0),
      [],
    );
    const stored = (query: string) => target.database.rows(z.looseObject({}), query);
    const digestRows = [
      { item_id: id, generation: ahead },
      { item_id: articleId, generation: articleAhead },
    ];

    assert.deepEqual(
      stored("select item_id, generation from digests order by item_id"),
      digestRows,
    );
    assert.deepEqual(stored("select id, generation, kept from thread_comments order by position"), [
      { id: "c1", generation: ahead, kept: 1 },
      { id: "c2", generation: ahead, kept: 0 },
    ]);

    const openDigests = () =>
      target.database.rowCount("jobs", "item_id = ? and kind = 'digest' and state <> 'done'", id);
    const reader = await target.detail(id);

    assert.equal(reader.digest, null);
    assert.equal(reader.comments.kept, 0);
    assert.deepEqual(
      reader.comments.nodes.map((node) => `${node.kind}:${node.id}`),
      ["comment:c1", "comment:c2"],
    );

    const [listed, ...searched] = await Promise.all(
      ["", "?q=zircon", "?q=tourmaline", "?q=garnet", "?q=beryl"].map((query) =>
        target.read("GET", `/api/items${query}`, ListedSchema),
      ),
    );

    assert.deepEqual(
      listed?.items.find((item) => item.id === id),
      { id, summary: null, tags: [], commentCount: { filter: "unfiltered", shown: 2, total: 2 } },
    );
    assert.deepEqual(
      searched.map(({ items }) => items),
      [[], [], [], []],
    );
    assert.deepEqual(
      itemNotesOf(await entriesOf(await exportedZip(target))),
      itemNotesOf(exported),
    );
    assert.ok(done.queuedDigests >= 1, JSON.stringify(done));
    assert.equal(openDigests(), 1);

    using mirror = await folderMirror(target);
    await mirror.topicPagesListing("The spinel reason.", true);
    assert.equal((await target.send("POST", "/api/items", { url: articleUrl })).status, 200);
    await until(
      "the article fetch fails",
      () => target.database.rowCount("items", "id = ? and fetch_result <> 'ok'", articleId),
      (failed) => failed === 1,
    );
    assert.deepEqual(
      stored("select item_id, generation from digests order by item_id"),
      digestRows,
    );
    assert.equal(target.database.rowCount("items", "generation + 1 = ?", articleAhead), 2);

    const pasted = await target.send("POST", "/api/items", {
      url,
      content: aheadThread("The second text.", `${FACT} Second, edited.`, "The beryl thread"),
    });

    assert.equal(pasted.status, 200, pasted.body);

    const fetched = await until(
      "the second Paste publishes",
      () => target.detail(id),
      (item) => item.postText?.includes("The second text.") === true,
    );

    assert.equal(target.database.rowCount("items", "id = ? and generation = ?", id, ahead), 1);

    assert.deepEqual(
      fetched.comments.nodes.map((node) => (node.kind === "comment" ? node.body : node.id)),
      [`${FACT} First garnet.`, `${FACT} Second, edited.`],
    );
    assert.deepEqual(
      stored("select id, generation, eligible from thread_comments order by position"),
      [
        { id: "c1", generation: ahead, eligible: 1 },
        { id: "c2", generation: ahead, eligible: 1 },
      ],
    );
    assert.deepEqual(stored("select item_id from digests"), [{ item_id: articleId }]);
    assert.equal(openDigests(), 1);
    assert.ok(
      (await mirror.topicPagesListing("The spinel reason.", false)).includes("The beryl thread"),
    );

    const again = await Instance.start();
    t.after(() => again.close());
    await again.setUp();
    await restoreLibrary({ from: target, into: again });

    assert.deepEqual((await again.read("GET", "/api/items?q=tourmaline", ListedSchema)).items, []);
    assert.deepEqual(stored("select item_id from item_tags"), [{ item_id: articleId }]);
  });
});
