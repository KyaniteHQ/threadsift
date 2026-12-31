import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { FileRefused } from "../src/core/contract/file-keys.ts";
import { HIGHLIGHT_EXACT_BYTES } from "../src/core/contract/highlight-contract.ts";
import { NOTE_MAX_CODE_POINTS } from "../src/core/contract/note-contract.ts";
import {
  RESTORE_DIRECTORY_BYTES,
  RESTORE_DIRECTORY_ENTRIES,
} from "../src/core/contract/restore-contract.ts";
import { oversizeLabel } from "../web/src/settings/export-text.ts";
import {
  assertRestoredAlike,
  exportChanging,
  readyEntries,
  restoredCopy,
} from "./export-change-run.ts";
import {
  downloadedZip,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { imagesOf, itemTextAt, notesOf, postTextKey, storeImages } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { untilRetried } from "./job-fixtures.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, entryOf, nameEndingWith, zipOf } from "./zip-fixtures.ts";

const PASSAGE = "quartz seam";

const LONG_NOTE = "n".repeat(NOTE_MAX_CODE_POINTS + 1);

describe("an Export names what Restore refuses", () => {
  let instance: Instance;
  let first: number;
  let second: number;

  const longNote = (id: number) => {
    instance.database.exec(
      "insert into notes (item_id, body, revision, updated_at) values (?, ?, 1, 1)",
      id,
      LONG_NOTE,
    );
  };

  const overLimit = {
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

  const restoreOf = async (id: number) =>
    restoredCopy(await downloadedZip(instance, id), (_into, status) => status);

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
    "counts a %s that is over the limit and names its Item",
    async (name) => {
      await overLimit[name]();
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

const named = (item: number) => ({
  state: "ready",
  refusedRecords: 0,
  incompleteFiles: 1,
  incompleteItems: [{ id: item, title: `Title of item-${String(item - 1)}` }],
});

async function endedExport(instance: Instance) {
  assert.equal((await instance.send("POST", "/api/export")).status, 202);

  return untilRetried(
    instance,
    "export",
    "the Export has ended",
    () => instance.read("GET", "/api/export", ExportStatusSchema),
    ({ state }) => state !== "running",
  );
}

describe("an Export names an Item whose stored file a Restore would leave out", () => {
  const ROWS = [
    "select id, title, author, topic_id, post_text from items order by id",
    "select item_id, title, key_points from digests order by item_id",
    "select item_id, body from notes order by item_id",
    "select id, item_id, exact from highlights order by id",
  ];
  const OVERSIZE = `${"A long line of an old text. ".repeat(4096)}\n`.repeat(80);

  let instance: Instance;
  let library: SavedLibrary;
  let id: number;

  const oldText = async (item: number) => {
    const key = postTextKey(item);

    await instance.core.files.put(key, new TextEncoder().encode(OVERSIZE));
    itemTextAt(instance, item, key);
  };
  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    library = await savedLibrary(instance, { inlineText: 2, fileText: 2 });
    id = firstLongText(library).id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await instance.close();
  });

  it("finishes without a file that is gone, and a Restore brings back everything else", async () => {
    const held = new Map(library.longTexts);
    const { images } = imagesOf(library.highlightedId, 1, 2, 10);

    held.delete(id);
    await storeImages(instance, { itemId: library.highlightedId, images });
    await instance.core.files.delete([postTextKey(id)]);

    const ready = await readyExport(instance);
    const entries = await entriesOf(await downloadedZip(instance, ready.id));

    assert.partialDeepStrictEqual(ready.status, named(id));
    assert.equal(notesOf(entries, id).length, 1);
    await assertRestoredAlike(instance, entries, ROWS);
    await restoredCopy(zipOf(entries), async (into, status) => {
      assert.ok(status.state === "done");
      assert.equal(status.missingFiles, 1);
      assert.equal((await into.detail(id)).postText, null);
      for (const [other, text] of held) {
        assert.equal((await into.detail(other)).postText, text);
      }
      for (const { key, bytes } of images) {
        const answer = await into.request(`/api/files/${key}`);

        assert.deepEqual(new Uint8Array(await answer.arrayBuffer()), bytes);
      }
    });
  });

  it("names a file saved while it ran that is gone by the time it is read", async () => {
    const [first = 0] = library.ids;
    const { images } = imagesOf(first, 1, 1, 10);
    const { status } = await exportChanging(instance, async () => {
      await storeImages(instance, { itemId: first, images });
      await instance.core.files.delete(images.map(({ key }) => key));
    });

    assert.partialDeepStrictEqual(status, named(first));
  });

  it("names an old text over the limit in the first pass and in a change pass, and keeps it in the zip", async () => {
    await oldText(id);

    const ready = await readyExport(instance);

    assert.partialDeepStrictEqual(ready.status, named(id));

    const [first = 0] = library.ids;
    const changed = await exportChanging(instance, () => oldText(first));
    const entries = await readyEntries(instance, changed);

    assert.partialDeepStrictEqual(changed.status, {
      incompleteFiles: 2,
      incompleteItems: [{ id: first }, { id }],
    });
    for (const item of [first, id]) {
      const name = nameEndingWith(entries, `/${postTextKey(item)}`);

      assert.equal(entryOf(entries, name).length, OVERSIZE.length);
    }
  });

  it("looks again for an image that is first missed at the second look, which a gone text asked for", async () => {
    const { images } = imagesOf(id, 1, 1, 10);
    const { files } = instance.core;
    const get = files.get.bind(files);
    let looks = 0;

    await storeImages(instance, { itemId: id, images });
    await files.delete([postTextKey(id)]);
    vi.spyOn(files, "get").mockImplementation((key, range) => {
      looks += key === images[0]?.key ? 1 : 0;

      return key === images[0]?.key && looks === 2 ? Promise.resolve(null) : get(key, range);
    });

    const { status } = await readyExport(instance);

    assert.partialDeepStrictEqual(status, named(id));
    assert.equal(looks, 3);
  });

  it.each(["the store fails", "the store refuses the file", "the key is of another Item"])(
    "fails when %s",
    async (fault) => {
      const { files } = instance.core;
      const get = files.get.bind(files);

      if (fault === "the key is of another Item") itemTextAt(instance, id, postTextKey(id + 50));

      vi.spyOn(files, "get").mockImplementation((key, range) =>
        key === postTextKey(id)
          ? Promise.reject(
              fault === "the store fails" ? new Error("down") : new FileRefused("a symlink"),
            )
          : get(key, range),
      );

      assert.partialDeepStrictEqual(await endedExport(instance), {
        state: "failed",
        failure: "gave-up",
      });
    },
  );

  it("fails when the store holds none of the files it is asked for", async () => {
    await instance.core.files.delete(
      [...library.longTexts.keys()].map((each) => postTextKey(each)),
    );
    assert.partialDeepStrictEqual(await endedExport(instance), {
      state: "failed",
      failure: "gave-up",
    });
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
