import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { accept, propose } from "./accept-fixtures.ts";
import {
  assertRestoredAlike,
  exportChanging,
  readyEntries,
  restoredCopy,
  rowsOf,
} from "./export-change-run.ts";
import { MIB, restoredBytes, imagesOf, notesOf, storeImages } from "./file-store-fixtures.ts";
import type { StagedImages } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";
import { assertSameBytes, entryOf, rootOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export { instanceWithLongText } from "./export-change-run.ts";

const PASSAGE = "quartz seam";

const PASSES = 50;

async function savedNote(instance: Instance, id: number, body: string): Promise<void> {
  const { note } = await instance.detail(id);

  await instance.read("PUT", `/api/items/${String(id)}/note`, NoteResponseSchema, {
    body,
    revision: note.revision,
  });
}

const KEPT_ROWS = [
  "select id, item_id, exact from highlights order by id",
  "select item_id, body from notes order by item_id",
];

export async function assertKeptWhileExporting(t: TestContext, instance: Instance) {
  const marked = await paste(instance, "marked-late", {
    title: "Marked late",
    postText: textHolding(PASSAGE),
  });
  const noted = await paste(instance, "noted-late", { title: "Noted late" });
  const exported = await exportChanging(t, instance, async () => {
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

const MERGED_ROWS = [
  "select items.id, topics.name as topic, (select json_group_array(tags.name order by item_tags.rowid) from item_tags join tags on tags.id = item_tags.tag_id where item_tags.item_id = items.id) as tags from items left join topics on topics.id = items.topic_id order by items.id",
  "select id, key, name from topics order by id",
  "select id, key, name from tags order by id",
  "select kind, from_key, into_tag_id, into_topic_id from pins order by kind, from_key",
];

export async function assertMergedWhileExporting(t: TestContext, instance: Instance) {
  await paste(instance, "merged", {
    title: "Merged item",
    topic: "Data stores",
    tags: ["field notes", "ml"],
  });
  await paste(instance, "survivor", {
    title: "Survivor item",
    topic: "Databases",
    tags: ["machine learning"],
  });

  const tagMerge = propose(instance, ["ml", "machine learning"]);
  const topicMerge = proposeTopics(instance, ["Data stores", "Databases"]);
  const exported = await exportChanging(t, instance, async () => {
    const answers = [await accept(instance, tagMerge), await accept(instance, topicMerge)];

    assert.deepEqual(
      answers.map(({ body }) => body),
      ['{"state":"done"}', '{"state":"done"}'],
    );
  });

  assert.equal(instance.database.rowCount("pins", "kind in ('tag-merge', 'topic-merge')"), 2);
  await assertRestoredAlike(instance, await readyEntries(instance, exported), MERGED_ROWS);
}

const MEDIA_ROWS = [
  "select item_id, position, file_key, size from media order by item_id, position",
];

export async function assertImagesStoredWhileExporting(t: TestContext, instance: Instance) {
  const id = await paste(instance, "pictured", { title: "Pictured" });
  const fresh = imagesOf(id, 901, 9, MIB);

  await storeImages(instance, imagesOf(id, 900, 2, MIB));

  const exported = await exportChanging(t, instance, () => storeImages(instance, fresh));
  const entries = await readyEntries(instance, exported);

  for (const { key, bytes } of fresh.images) {
    assertSameBytes(entryOf(entries, `${rootOf(entries)}changes/1/${key}`), bytes, key);
  }

  const held = rowsOf(instance, MEDIA_ROWS);

  await restoredCopy(entries, async (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.deepEqual(rowsOf(into, MEDIA_ROWS), held);

    const stored = await Promise.all(fresh.images.map(({ key }) => restoredBytes(into, key)));

    fresh.images.forEach(({ key, bytes }, at) => {
      assertSameBytes(stored[at] ?? new Uint8Array(), bytes, key);
    });
  });
}

const PICTURE = /!\[[^\]]*\]\((?<link>[^)\s]+)\)/gu;

function shown(instance: Instance, { itemId, images }: Readonly<StagedImages>): void {
  instance.database.exec(
    "update items set post_text = ? || post_text where id = ?",
    images.map(({ key }) => `![a picture](/api/files/${key})\n\n`).join(""),
    itemId,
  );
}

function picturesOf(entries: Entries, notes: ReadonlyArray<string>): ReadonlyArray<string> {
  return notes.flatMap((note) =>
    Array.from(new TextDecoder().decode(entryOf(entries, note)).matchAll(PICTURE), (match) =>
      decodeURIComponent(
        new URL(match.groups?.["link"] ?? "", `file:///${note}`).pathname.slice(1),
      ),
    ),
  );
}

export async function assertNoteWrittenAgain(t: TestContext, instance: Instance) {
  const id = await paste(instance, "retitled", { title: "The first title" });
  const late = await paste(instance, "pictured-late", { title: "Pictured late" });
  const kept = imagesOf(id, 902, 1, 1);
  const fresh = imagesOf(late, 903, 1, 1);
  let slices = 0;

  await storeImages(instance, kept);
  shown(instance, kept);

  const exported = await exportChanging(
    t,
    instance,
    async () => {
      slices += 1;

      if (slices === 1) {
        instance.database.exec(
          "update digests set title = 'The second title' where item_id = ?",
          id,
        );
        await storeImages(instance, fresh);
        shown(instance, fresh);
      }

      if (slices === 2) await savedNote(instance, late, "A note saved after the first pass.");
    },
    "every",
  );
  const entries = await readyEntries(instance, exported);
  const root = rootOf(entries);
  const notes = (folder: string) =>
    notesOf(entries, id, folder).map((name) => new TextDecoder().decode(entryOf(entries, name)));
  const [first, ...others] = notes("");
  const [second, ...later] = notes("changes/1/");

  assert.deepEqual([others, later], [[], []]);
  assert.match(first ?? "", /The first title/u);
  assert.match(second ?? "", /The second title/u);
  assert.deepEqual(
    ["changes/1/", "changes/2/"].map((folder) =>
      picturesOf(entries, [...notesOf(entries, id, folder), ...notesOf(entries, late, folder)]),
    ),
    [
      [`${root}${kept.images[0]?.key ?? ""}`, `${root}changes/1/${fresh.images[0]?.key ?? ""}`],
      [`${root}changes/1/${fresh.images[0]?.key ?? ""}`],
    ],
  );
  await assertRestoredAlike(instance, entries, [
    "select item_id, title, summary, key_points from digests order by item_id",
    ...KEPT_ROWS,
    ...MEDIA_ROWS,
  ]);
}

export async function assertChangeBeforeLastCommit(t: TestContext, instance: Instance) {
  const noted = await paste(instance, "noted-last", { title: "Noted last" });
  const exported = await exportChanging(
    t,
    instance,
    () => savedNote(instance, noted, "A note saved as the Export ended."),
    "tail",
  );
  const entries = await readyEntries(instance, exported);

  assert.deepEqual([exported.changes, exported.tails], [1, 2]);
  assert.equal(instance.database.rowCount("library_changes"), 0);
  await assertRestoredAlike(instance, entries, KEPT_ROWS);
}

export async function assertBusyLibraryFails(t: TestContext, instance: Instance) {
  const id = await paste(instance, "busy", { title: "Busy" });
  const touch = () => {
    instance.database.exec("update items set title = title where id = ?", id);
  };
  const { status, changes } = await exportChanging(t, instance, touch, "every");
  const logged = instance.database.rowCount("library_changes");

  touch();
  assert.deepEqual(
    [status.state, status.state === "failed" && status.failure, changes],
    ["failed", "library-busy", PASSES + 1],
  );
  assert.equal(instance.database.rowCount("library_changes"), logged);
}
