import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { openDigestJobs, paste, saveProvider, until } from "./library-fixtures.ts";
import { restoreLibrary, restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, recordLines, withChangeLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.looseObject({});

describe("a Restore brings back each record as the last pass of the Export wrote it", () => {
  let source: Instance;
  let target: Instance;
  let library: SavedLibrary;
  let entries: Entries;

  before(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, { inlineText: 1, fileText: 0 });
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
});
