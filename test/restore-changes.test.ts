import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { TestContext } from "node:test";

import { z } from "zod";

import { propose, tagId } from "./accept-fixtures.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { openDigestJobs, paste, saveProvider, until } from "./library-fixtures.ts";
import { declinedPairs, headsOf, seedDeclined } from "./proposal-seed.ts";
import { restoreLibrary, restoredDone, startedRestore } from "./restore-fixtures.ts";
import {
  TEXT,
  entriesOf,
  nameEndingWith,
  recordLines,
  withChangeLines,
  withEntry,
  withRecordLines,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.looseObject({});

async function emptyInstance(t: TestContext): Promise<Instance> {
  const into = await Instance.start({ secretKey: SECRET_KEY });

  t.after(() => into.close());
  await into.setUp();

  return into;
}

describe("a Restore brings back each record as the last pass of the Export wrote it", () => {
  let source: Instance;
  let target: Instance;
  let library: SavedLibrary;
  let entries: Entries;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, { inlineText: 1, fileText: 1 });
    assert.equal(
      (await source.send("PUT", "/api/settings/reddit", { archiveFill: true })).status,
      200,
    );
    entries = await entriesOf(await exportedZip(source));
    target = await Instance.start({ secretKey: SECRET_KEY });
    await target.setUp();
  });

  after(async () => {
    await source.close();
    await target.close();
  });

  it("restores the line of the last pass for a changed record, leaves out a record that a later pass removed, and counts no line it passes over as dropped", async () => {
    const [note = "{}"] = recordLines(entries, "notes");
    const [highlight = "{}"] = recordLines(entries, "highlights");
    const bodied = (body: string) => JSON.stringify({ ...RowSchema.parse(JSON.parse(note)), body });
    const { id } = z.looseObject({ id: z.number() }).parse(JSON.parse(highlight));
    const changed = [
      [1, "notes", [bodied("The first pass.")]],
      [2, "notes", [bodied("The second pass.")]],
      [1, "highlights", [highlight]],
      [2, "highlights", [JSON.stringify([id])]],
    ] as const;
    const zip = changed.reduce(
      (held, [pass, table, lines]) => withChangeLines(held, pass, table, lines),
      entries,
    );

    await startedRestore(target, zipOf(zip));

    const done = await restoredDone(target);

    assert.deepEqual(
      [
        done.restored["notes"],
        done.restored["highlights"] ?? 0,
        Object.entries(done.dropped).filter(([, count]) => count > 0),
      ],
      [1, 0, []],
    );
    assert.equal((await target.detail(library.highlightedId)).note.body, "The second pass.");
    assert.deepEqual(
      ["highlights", "restore_changes"].map((table) => target.database.rowCount(table)),
      [0, 0],
    );
  });

  it("counts as dropped the other lines of the pass it takes the Reddit setting from, and no line of the ordinary files it passes over", async (t) => {
    const into = await emptyInstance(t);
    const [setting = "{}"] = recordLines(entries, "reddit_settings");
    const ordinary = withRecordLines(entries, "reddit_settings", () => [setting, setting, setting]);
    const fromPass = setting.replace('"archive_fill":1', '"archive_fill":0');
    const zip = withChangeLines(ordinary, 1, "reddit_settings", [fromPass, fromPass]);

    await startedRestore(into, zipOf(zip));

    const done = await restoredDone(into);

    assert.deepEqual([done.restored["reddit_settings"], done.dropped["reddit_settings"]], [1, 1]);
    assert.equal(into.database.rowCount("reddit_settings", "archive_fill = 0"), 1);
  });

  it("puts back the post text file of the ordinary files when a folder numbered above the 50 passes an Export writes holds its key", async (t) => {
    const into = await emptyInstance(t);
    const { id, text } = firstLongText(library);
    const name = nameEndingWith(entries, `/items/${String(id)}/post-1-1.md`);
    const folder = name.replace("/items/", "/changes/51/items/");

    await startedRestore(into, zipOf(withEntry(entries, folder, TEXT.encode("forged"))));
    await restoredDone(into);
    assert.equal((await into.detail(id)).postText, text);
  });
});

describe("a Restore does not run again the work an Export cut short", () => {
  it("shows an Item whose Digest job was open when the Export read it as interrupted, and opens no Digest job for it", async (t) => {
    const from = await Instance.start({ secretKey: SECRET_KEY });
    const into = await Instance.start({ secretKey: SECRET_KEY });

    t.after(async () => {
      await from.close();
      await into.close();
    });
    await from.setUp();
    await into.setUp();
    await saveProvider(from);
    await saveProvider(into);

    const id = await paste(from, "open-digest", { title: "Open", noDigest: true, unsettled: true });

    await until(
      "the first attempt fails",
      () => from.database.rowCount("jobs", "kind = 'digest' and state = 'queued' and attempts = 1"),
      (failed) => failed === 1,
    );
    await restoreLibrary({ from, into });

    assert.equal((await into.detail(id)).digestFailure, "interrupted");
    assert.equal(openDigestJobs(into, id), 0);
  });

  it("brings back a merge that was being applied when the Export read it as open with no run, and keeps a declined pair", async (t) => {
    const from = await Instance.start();
    const into = await Instance.start({ secretKey: SECRET_KEY });

    t.after(async () => {
      await from.close();
      await into.close();
    });
    await from.setUp();
    await into.setUp();
    await paste(from, "tagged", { title: "Tagged", tags: ["ml", "machine learning", "ai"] });

    const id = propose(from, ["ml", "machine learning"], "applying");
    const declined = [tagId(from, "ml"), tagId(from, "ai")] as const;

    seedDeclined(from, "tag-merge", declined);
    await restoreLibrary({ from, into });

    assert.deepEqual(headsOf(from), [[id, "accepted"]]);
    assert.deepEqual(headsOf(into), [[id, "open"]]);
    assert.equal(into.database.rowCount("tag_merge_proposals", "proposal_id = ?", id), 1);
    assert.equal(into.database.rowCount("merge_runs"), 0);
    assert.deepEqual(declinedPairs(into, "tag-merge"), [declined.toSorted((a, b) => a - b)]);
  });
});
