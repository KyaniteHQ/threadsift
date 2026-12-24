import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { assertRestoredAlike, exportChanging, readyEntries } from "./export-change-run.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const PASSAGE = "quartz seam";

async function savedNote(instance: Instance, id: number, body: string): Promise<void> {
  const { note } = await instance.detail(id);

  await instance.read("PUT", `/api/items/${String(id)}/note`, NoteResponseSchema, {
    body,
    revision: note.revision,
  });
}

const KEPT_ROWS = [
  "select id from items order by id",
  "select id, item_id, exact from highlights order by id",
  "select item_id, body from notes order by item_id",
];

export async function assertKeptWhileExporting(t: TestContext, instance: Instance) {
  const marked = await paste(instance, "marked-late", {
    title: "Marked late",
    postText: textHolding(PASSAGE),
  });
  const noted = await paste(instance, "noted-late", { title: "Noted late" });
  const dropped = await paste(instance, "deleted-late", { title: "Deleted late" });
  const exported = await exportChanging(t, instance, async () => {
    assert.equal((await instance.send("DELETE", `/api/items/${String(dropped)}`)).status, 204);
    await keepPassage(instance, marked, PASSAGE);
    await savedNote(instance, noted, "A note saved while the Export ran.");
  });

  assert.deepEqual(
    [
      instance.database.rowCount("highlights", "item_id = ?", marked),
      instance.database.rowCount("notes", "item_id = ?", noted),
    ],
    [1, 1],
  );
  await assertRestoredAlike(instance, await readyEntries(instance, exported), KEPT_ROWS);
}
