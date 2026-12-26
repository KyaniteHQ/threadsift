import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { HIGHLIGHT_EXACT_BYTES } from "../src/core/contract/highlight-contract.ts";
import { NOTE_MAX_CODE_POINTS } from "../src/core/contract/note-contract.ts";
import {
  RESTORE_DIRECTORY_BYTES,
  RESTORE_DIRECTORY_ENTRIES,
} from "../src/core/contract/restore-contract.ts";
import { oversizeLabel } from "../web/src/settings/export-text.ts";
import { exportChanging } from "./export-change-run.ts";
import { downloadedZip, readyExport } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, zipOf } from "./zip-fixtures.ts";

const PASSAGE = "quartz seam";

const LONG_NOTE = "n".repeat(NOTE_MAX_CODE_POINTS + 1);

describe("an Export names what Restore refuses", () => {
  let instance: Instance;
  let first: number;
  let second: number;

  const longNote = (id: number) => {
    instance.database.exec(
      "insert into notes (item_id, body, revision, created_at, updated_at) values (?, ?, 1, 1, 1)",
      id,
      LONG_NOTE,
    );
  };

  const oldRecords = {
    note: () => {
      longNote(first);
    },
    "repository description": () => {
      instance.database.exec(
        "insert into github_repos (item_id, description, stars, topics, pushed_at) values (?, ?, 1, '[]', 1)",
        first,
        "d".repeat(10_001),
      );
    },
    "highlight quote": async () => {
      await keepPassage(instance, first, PASSAGE);
      instance.database.exec(
        "update highlights set exact = ? where item_id = ?",
        "q".repeat(HIGHLIGHT_EXACT_BYTES + 1),
        first,
      );
    },
  };

  const restoreOf = async (id: number) => {
    const zip = await downloadedZip(instance, id);
    const into = await Instance.start();

    try {
      await into.setUp();
      await startedRestore(into, zip);

      return await settledRestore(into, ["done", "failed"]);
    } finally {
      await into.close();
    }
  };

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    const ids = await pasteInOrder(
      instance,
      ["one", "two"].map(
        (slug) => [slug, { title: `Title ${slug}`, postText: textHolding(PASSAGE) }] as const,
      ),
    );
    assert.ok(ids[0] !== undefined && ids[1] !== undefined);
    [first, second] = [ids[0], ids[1]];
  });

  afterEach(() => instance.close());

  it("says nothing about a library that Restore takes", async () => {
    const { id, status } = await readyExport(instance);

    assert.deepEqual([status.refusedRecords, status.refusedItems], [0, []]);
    assert.equal((await restoreOf(id)).state, "done");
  });

  it.each(["note", "repository description", "highlight quote"] as const)(
    "counts an old %s that is over the limit and names its Item",
    async (name) => {
      await oldRecords[name]();
      const { id, status } = await readyExport(instance);

      assert.deepEqual(
        [status.refusedRecords, status.refusedItems],
        [1, [{ id: first, title: "Title one" }]],
      );
      assert.partialDeepStrictEqual(await restoreOf(id), { state: "failed", failure: "format" });
    },
  );

  it("counts one that a change pass writes", async () => {
    const { id, status } = await exportChanging(instance, () => {
      longNote(second);
    });

    assert.partialDeepStrictEqual(status, {
      state: "ready",
      refusedRecords: 1,
      refusedItems: [{ id: second, title: "Title two" }],
    });
    assert.equal((await restoreOf(id)).state, "failed");
  });
});

it("refuses an Item id below 1, whose files an Export would leave out", async () => {
  const from = await Instance.start();
  const into = await Instance.start();

  try {
    await from.setUp();
    await into.setUp();
    await pasteInOrder(from, [["one", { title: "Title one", postText: textHolding(PASSAGE) }]]);
    const { id } = await readyExport(from);
    const entries = await entriesOf(await downloadedZip(from, id));
    const forged = new Map(
      Array.from(entries, ([name, bytes]) => {
        const text = new TextDecoder().decode(bytes);

        return [
          name,
          name.endsWith(".jsonl")
            ? new TextEncoder().encode(
                text
                  .replaceAll(/"item_id":1\b/gu, '"item_id":0')
                  .replace(/^\{"id":1,"source"/u, '{"id":0,"source"'),
              )
            : bytes,
        ] as const;
      }),
    );

    await startedRestore(into, zipOf(forged));
    assert.partialDeepStrictEqual(await settledRestore(into, ["done", "failed"]), {
      state: "failed",
      failure: "format",
    });
    assert.equal(into.database.rowCount("items"), 0);
  } finally {
    await from.close();
    await into.close();
  }
});

it("warns about a list of files that Restore refuses for its size", () => {
  const zip = { entries: RESTORE_DIRECTORY_ENTRIES.cloudflare, zipBytes: RESTORE_DIRECTORY_BYTES };

  assert.equal(oversizeLabel({ ...zip, directoryBytes: RESTORE_DIRECTORY_BYTES }), null);
  assert.match(
    oversizeLabel({ ...zip, directoryBytes: RESTORE_DIRECTORY_BYTES + 1 }) ?? "",
    /no instance can restore it/u,
  );
});
