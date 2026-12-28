import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { EXPORT_SLICE_ITEMS } from "../src/core/contract/export-contract.ts";
import { seedVolume } from "./accept-fixtures.ts";
import { assertKeptWhileExporting } from "./export-change-fixtures.ts";
import {
  EXPORT_LIBRARY,
  downloadedZip,
  exportedZip,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { notesOf, postTextKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { assertSameBytes, entriesOf, entryOf, linesOf, rootOf } from "./zip-fixtures.ts";
import { readStoredZip } from "./zip-read.ts";

describe("an Export of a library too big for one slice is one complete zip", () => {
  let instance: Instance;
  let library: SavedLibrary;
  let zip: Uint8Array;
  let parts: number;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    library = await savedLibrary(instance, EXPORT_LIBRARY);

    const ready = await readyExport(instance);
    zip = await downloadedZip(instance, ready.id);
    assert.equal(ready.status.state, "ready");
    parts = ready.status.parts;
  });

  afterAll(() => instance.close());

  it("reads back the same under an independent zip reader and the Restore reader, with one root folder", async () => {
    assert.ok(parts >= 3, `${String(parts)} slices`);

    const independent = readStoredZip(zip);
    const entries = await entriesOf(zip);

    assert.deepEqual([...entries.keys()].toSorted(), [...independent.keys()].toSorted());
    for (const [name, bytes] of entries) {
      assertSameBytes(bytes, entryOf(independent, name), name);
    }
    assert.match(rootOf(entries), /^threadsift-\d{4}-\d{2}-\d{2}\/$/u);
    assert.ok([...entries.keys()].every((name) => name.startsWith(rootOf(entries))));
  });

  it("holds one Markdown note for every Item and the post text file of each Item that stores one, whole, in the zip", async () => {
    const entries = await entriesOf(zip);
    const root = rootOf(entries);

    for (const id of library.ids) {
      const inFolder = [...entries.keys()].filter((name) =>
        name.startsWith(`${root}items/${String(id)}/`),
      );
      const isLong = library.longTexts.has(id);

      assert.equal(notesOf(entries, id).length, 1, `note of ${String(id)}`);
      assert.equal(inFolder.length, isLong ? 2 : 1, `files of ${String(id)}`);
    }

    for (const [id, text] of library.longTexts) {
      assertSameBytes(
        entryOf(entries, `${root}${postTextKey(id)}`),
        new TextEncoder().encode(text),
        `post text file of ${String(id)}`,
      );
    }

    const [first] = library.ids;
    const noteName = [...entries.keys()].find((name) =>
      name.startsWith(`${root}items/${String(first)}/note-`),
    );

    assert.ok(noteName !== undefined, "the Export holds the Markdown note of the first Item");

    const note = new TextDecoder().decode(entryOf(entries, noteName));

    assert.match(note, /Title of item-0/u);
    assert.match(note, /A short summary\./u);
    assert.match(note, /quartz seam/u);
    assert.ok(note.includes(String.raw`50% of $5! \#reading \%\%hidden\%\% \=\=marked\=\=`));
    assert.equal(
      linesOf(entryOf(entries, `${root}records/items.1.jsonl`)).length,
      library.ids.length,
    );
  });
});

describe("a change made while an Export runs is in its zip, and a Restore brings it back", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("brings back a Highlight and a Note added after a slice read their tables", async () => {
    await assertKeptWhileExporting(instance);
  });
});

it("holds one note for every Item of a library with more Items than one slice takes", async (t) => {
  const instance = await Instance.start();
  const items = EXPORT_SLICE_ITEMS + 5;

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  seedVolume(instance, { items, from: 1 });

  const entries = await entriesOf(await exportedZip(instance));
  const notes = [...entries.keys()].filter((name) => /\/items\/\d+\/note-[^/]+\.md$/u.test(name));

  assert.equal(notes.length, items);
});
