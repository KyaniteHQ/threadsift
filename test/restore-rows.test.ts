import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import { z } from "zod";

import {
  MARKED_PASSAGE,
  aheadThread,
  exportedZip,
  firstLongText,
  libraryAhead,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { itemsListed, openDigestJobs, saveProvider, until } from "./library-fixtures.ts";
import { FACT, redditAddressOf } from "./reader-thread-fixtures.ts";
import {
  archiveSetting,
  failedAfterRetries,
  folderMirror,
  restoreLibrary,
  restoreProgress,
  restoredDone,
  startedRestore,
} from "./restore-fixtures.ts";
import { NO_TEXT, replacedRestored, storedText, withoutPostText } from "./session-fixtures.ts";
import {
  aheadZip,
  entriesOf,
  itemNotesOf,
  manifestOf,
  nameEndingWith,
  withCopiedLines,
  withRecordLines,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

describe("a Restore counts the rows and the files it leaves out, and anchors Highlights again in the restored text", () => {
  let source: Instance;
  let library: SavedLibrary;
  let entries: Entries;
  let target: Instance;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, { inlineText: 3, fileText: 1 });
    assert.equal(
      (await source.send("PUT", "/api/settings/reddit", { archiveFill: false })).status,
      200,
    );
    entries = await entriesOf(await exportedZip(source));
  });

  after(() => source.close());

  afterEach(() => target.close());

  const started = async (changed: Entries, prepare?: (into: Instance) => Promise<void>) => {
    target = await Instance.start({ secretKey: SECRET_KEY });
    await target.setUp();
    await prepare?.(target);

    return startedRestore(target, zipOf(changed));
  };

  const restored = async (changed: Entries, prepare?: (into: Instance) => Promise<void>) => {
    await started(changed, prepare);

    return restoredDone(target);
  };

  const withLines = (
    table: string,
    change: (lines: ReadonlyArray<string>) => ReadonlyArray<string>,
  ) => withRecordLines(entries, table, change);

  it("leaves out a row that repeats the key of an earlier row and counts it in dropped, keeps the first Reddit setting record, and gives up on one with a key other than 1", async () => {
    const repeated = withCopiedLines(
      withLines("topics", (lines) => [...lines, ...lines.slice(0, 1)]),
      "reddit_settings",
      '"archive_fill":0',
      '"archive_fill":1',
    );
    const done = await restored(repeated);

    assert.equal(done.dropped["topics"], 1);
    assert.equal(done.restored["topics"], manifestOf(entries).tables["topics"]?.rows);
    assert.deepEqual([done.restored["reddit_settings"], done.dropped["reddit_settings"]], [1, 1]);
    assert.deepEqual(await archiveSetting(target), { archiveFill: false });

    await target.close();
    const id = await started(withCopiedLines(entries, "reddit_settings", '"id":1', '"id":2'));
    const failed = await failedAfterRetries(target);

    assert.equal(failed.state === "failed" && failed.failure, "gave-up");
    assert.equal(restoreProgress(target, id).phase, "tables");

    await target.close();
    target = await replacedRestored(source, entries, library);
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
    const [lacking, replacedLacking] = withoutPostText(entries, longId);
    const done = await restored(lacking);

    assert.deepEqual([done.missingFiles, done.files], [1, 0]);
    assert.deepEqual(await storedText(target, longId), NO_TEXT);

    await target.close();
    const replaced = await restored(replacedLacking);

    assert.deepEqual([replaced.missingFiles, await storedText(target, longId)], [1, NO_TEXT]);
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

    const { id, articleId } = await libraryAhead(own);
    const articleUrl = "https://ahead.invalid/article";
    const exported = await entriesOf(await exportedZip(own));
    const { ahead, articleAhead, zipped } = aheadZip(own, exported, id, articleId);

    const done = await restored(zipped, saveProvider);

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

    const reader = await target.detail(id);

    assert.equal(reader.digest, null);
    assert.equal(reader.comments.kept, 0);
    assert.deepEqual(
      reader.comments.nodes.map((node) => `${node.kind}:${node.id}`),
      ["comment:c1", "comment:c2"],
    );

    const [listed, ...searched] = await Promise.all(
      ["", "?q=zircon", "?q=tourmaline", "?q=garnet", "?q=beryl"].map((query) =>
        itemsListed(target, query),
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
    assert.equal(openDigestJobs(target, id), 1);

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
      url: redditAddressOf("q7"),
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
    assert.equal(openDigestJobs(target, id), 1);
    assert.ok(
      (await mirror.topicPagesListing("The spinel reason.", false)).includes("The beryl thread"),
    );

    const again = await Instance.start();
    t.after(() => again.close());
    await again.setUp();
    await restoreLibrary({ from: target, into: again });

    assert.deepEqual((await itemsListed(again, "?q=tourmaline")).items, []);
    assert.deepEqual(stored("select item_id from item_tags"), [{ item_id: articleId }]);
  });
});
