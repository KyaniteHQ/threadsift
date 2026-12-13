import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import { z } from "zod";

import {
  MARKED_PASSAGE,
  exportedZip,
  firstLongText,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { FACT, comment, redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import {
  entriesOf,
  itemNotesOf,
  manifestOf,
  nameEndingWith,
  rootOf,
  withRecordLines,
  withoutEntry,
  zipOf,
} from "./zip-fixtures.ts";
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

describe("a Restore counts the rows and the files it leaves out, and anchors Highlights again in the restored text", () => {
  let source: Instance;
  let library: SavedLibrary;
  let entries: Entries;
  let target: Instance;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, { inlineText: 3, fileText: 1 });
    entries = await entriesOf(await exportedZip(source));
  });

  after(() => source.close());

  afterEach(() => target.close());

  const restored = async (changed: Entries) => {
    target = await Instance.start();
    await target.setUp();
    await startedRestore(target, zipOf(changed));

    return restoredDone(target);
  };

  const withLines = (
    table: string,
    change: (lines: ReadonlyArray<string>) => ReadonlyArray<string>,
  ) => withRecordLines(entries, table, change);

  it("leaves out a row that repeats the key of an earlier row and counts it in dropped", async () => {
    const done = await restored(withLines("topics", (lines) => [...lines, ...lines.slice(0, 1)]));

    assert.equal(done.dropped["topics"], 1);
    assert.equal(done.restored["topics"], manifestOf(entries).tables["topics"]?.rows);
  });

  it("counts kept Items and Log entries without their Topic and drops a duplicate Log entry and an orphan Note", async () => {
    const orphan = withLines("notes", (lines) =>
      lines.map((line) =>
        line.replace(`"item_id":${String(library.highlightedId)}`, '"item_id":9999'),
      ),
    );

    const changed = withRecordLines(orphan, "items", (lines) =>
      lines.map((line) => {
        const row = z.looseObject({ id: z.number() }).parse(JSON.parse(line));
        return row.id === library.highlightedId ? JSON.stringify({ ...row, topic_id: 9999 }) : line;
      }),
    );
    const withLog = withRecordLines(changed, "log_entries", ([first, ...rest]) => {
      assert.ok(first !== undefined);
      const entry = JSON.stringify({
        ...z.looseObject({}).parse(JSON.parse(first)),
        topic_id: 9999,
      });
      return [entry, ...rest, entry];
    });
    const done = await restored(withLog);

    assert.deepEqual(done.topicRows, { kind: "counted", items: 1, logEntries: 1 });
    const { tables } = manifestOf(entries);
    assert.equal(done.restored["items"], tables["items"]?.rows);
    assert.equal(done.restored["log_entries"], tables["log_entries"]?.rows);
    assert.equal(done.dropped["log_entries"], 1);

    assert.equal(done.dropped["notes"], 1);
    assert.equal(done.restored["notes"], 0);
    assert.equal((await target.detail(library.highlightedId)).note.body, null);
  });

  it("counts a stored file the zip lacks as missing, keeps the Item and shows it with no text", async () => {
    const { id: longId } = firstLongText(library);
    const lacking = withoutEntry(entries, `${rootOf(entries)}${postTextKey(longId)}`);
    const done = await restored(lacking);

    assert.equal(done.missingFiles, 1);
    assert.equal(done.files, 0);

    const item = await target.detail(longId);

    assert.equal(item.id, longId);
    assert.equal(item.postText, null);
  });

  it("takes the status of a Highlight from the restored text and not from the exported columns", async () => {
    const lost = withLines("highlights", (lines) =>
      lines.map((line) =>
        line
          .replace('"status":"attached"', '"status":"gone"')
          .replace(/"start":\d+/u, '"start":null'),
      ),
    );

    assert.notEqual(
      new TextDecoder().decode(lost.get(nameEndingWith(lost, "/records/highlights.1.jsonl"))),
      new TextDecoder().decode(entries.get(nameEndingWith(entries, "/records/highlights.1.jsonl"))),
    );

    await restored(lost);

    const { highlights, postText } = await target.detail(library.highlightedId);

    assert.deepEqual(
      highlights.items.map(({ status }) => status),
      ["attached"],
    );
    assert.deepEqual(
      highlights.items.map((highlight) => ("start" in highlight ? highlight.start : null)),
      [postText?.indexOf(MARKED_PASSAGE)],
    );
  });

  it("Restore with a Digest ahead of its Item", async (t) => {
    const own = await Instance.start();
    t.after(() => own.close());
    await own.setUp();

    const url = redditAddressOf("q7");
    const threadWith = (selftext: string, reply: string) =>
      threadOf("q7", { is_self: true, url, selftext, num_comments: 2 }, [
        comment("c1", "t3_q7", "first", `${FACT} First garnet.`),
        comment("c2", "t3_q7", "second", reply),
      ]);

    const id = await paste(own, "ahead", {
      title: "The beryl thread",
      url,
      content: threadWith("The first text of the post.", `${FACT} Second.`),
      kept: ["c1"],
      summary: "The zircon Summary.",
      tags: ["tourmaline"],
    });
    const articleUrl = "https://ahead.invalid/article";
    const articleId = await paste(own, "ahead-article", {
      title: "An article",
      url: articleUrl,
      postText: "An article whose Digest is ahead of it.",
    });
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

    target = await Instance.start({ secretKey: SECRET_KEY });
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
      content: threadWith("The second text of the post.", `${FACT} Second, edited.`),
    });

    assert.equal(pasted.status, 200, pasted.body);

    const fetched = await until(
      "the second Paste publishes",
      () => target.detail(id),
      (item) => item.postText?.includes("The second text of the post.") === true,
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
  });
});
