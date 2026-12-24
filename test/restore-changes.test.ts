import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, recordLines, withChangeLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.looseObject({});

describe("a Restore brings back each record as the last pass of the Export wrote it", () => {
  let source: Instance;
  let target: Instance;
  let library: SavedLibrary;
  let entries: Entries;

  beforeAll(async () => {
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

  afterAll(async () => {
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
