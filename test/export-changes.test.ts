import assert from "node:assert/strict";
import { posix } from "node:path";

import { afterEach, beforeEach, describe, it } from "vitest";

import { assertRestoredAlike, exportChanging, readyEntries } from "./export-change-run.ts";
import { savedNote } from "./export-restore-fixtures.ts";
import { imagesOf, notesOf, storeImages } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, pasteInOrder } from "./library-fixtures.ts";
import { assertSameBytes, entryOf, manifestOf, nameEndingWith } from "./zip-fixtures.ts";

const ITEMS = 45;

const HIGHLIGHTS = 2500;

const LARGE_TEXTS = 10;

const LARGE_TEXT = "A line of a long text that the owner saved again. ".repeat(18_000);

const IMAGE_BYTES = 2 * 1024 * 1024;

const ROWS = [
  "select id, title, post_text from items order by id",
  "select item_id, title, key_points from digests order by item_id",
  "select id, item_id, exact from highlights order by id",
  "select item_id, file_key, size from media order by item_id, position",
  "select item_id, body from notes order by item_id",
];

describe("changes made while an Export runs are in its zip, however many there are", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const showImages = (id: number, images: ReadonlyArray<Readonly<{ key: string }>>) => {
    instance.database.exec(
      "update items set post_text = ? where id = ?",
      images.map(({ key }) => `![A picture](/api/files/${key})`).join("\n\n"),
      id,
    );
  };

  it("holds a new note for each changed Item and each new image, when they fill more than one slice", async () => {
    const ids = await pasteInOrder(
      instance,
      Array.from(
        { length: ITEMS },
        (_, at) => [`item-${String(at)}`, { title: "Before" }] as const,
      ),
    );
    const [pictured = 0, removed = 0, crowded = 0, marked = 0, illustrated = 0] = ids;
    const { images: large } = imagesOf(pictured, 1, 5, IMAGE_BYTES);
    const { images: early } = imagesOf(illustrated, 1, 2, 10);
    const { images: small } = imagesOf(crowded, 2, 210, 10);

    await storeImages(instance, { itemId: illustrated, images: early });
    showImages(illustrated, early);

    const exported = await exportChanging(instance, async () => {
      await storeImages(instance, { itemId: pictured, images: large });
      await storeImages(instance, { itemId: crowded, images: small });
      showImages(pictured, large);
      instance.database.exec(
        "with recursive n(at) as (select 1 union all select at + 1 from n where at < ?) insert into highlights (item_id, exact, prefix, suffix, hint, created_at, status) select ?, 'x' || at, '', '', 0, 1, 'gone' from n",
        HIGHLIGHTS,
        marked,
      );
      await savedNote(instance, marked, "A Note saved while the Export ran.");
      instance.database.exec("update digests set title = 'After ' || item_id");
      instance.database.exec(
        "update items set post_text = ? where id in (select id from items order by id desc limit ?)",
        LARGE_TEXT,
        LARGE_TEXTS,
      );
      assert.equal((await instance.send("DELETE", `/api/v1/items/${String(removed)}`)).status, 204);
    });
    const entries = await readyEntries(instance, exported);
    assert.deepEqual(manifestOf(entries)["filePasses"], [1]);

    for (const id of ids.filter((each) => each !== removed)) {
      const [note, ...others] = notesOf(entries, id, String.raw`changes/\d+/`);

      assert.ok(note !== undefined && others.length === 0, `the changed note of ${String(id)}`);
      assert.ok(
        new TextDecoder().decode(entryOf(entries, note)).includes(`After ${String(id)}`),
        note,
      );
    }

    for (const { key, bytes } of [...large, ...small]) {
      assertSameBytes(entryOf(entries, nameEndingWith(entries, `/${key}`)), bytes, key);
    }

    for (const [id, images] of [
      [pictured, large],
      [illustrated, early],
    ] as const) {
      const [note = ""] = notesOf(entries, id, String.raw`changes/\d+/`);
      const links = [
        ...new TextDecoder().decode(entryOf(entries, note)).matchAll(/!\[[^\]]*\]\(<?([^)>]+)/gu),
      ].map(([, link = ""]) => posix.join(posix.dirname(note), link));

      assert.equal(links.length, images.length);
      assert.deepEqual(
        links.filter((link) => !entries.has(link)),
        [],
      );
    }

    const guide = new TextDecoder().decode(
      entryOf(entries, nameEndingWith(entries, "/newest-notes.txt")),
    );
    const kept = ids.filter((id) => id !== removed).join(", ");

    assert.ok(guide.includes(`The newest note is in changes/1/items/ for: ${kept}\n`), guide);
    assert.ok(guide.includes(`so any note here is old: ${String(removed)}\n`), guide);

    await assertRestoredAlike(instance, entries, ROWS);
  });

  it("holds a change made while its last slice was written", async () => {
    const id = await paste(instance, "late", { title: "Before" });
    const exported = await exportChanging(
      instance,
      () => {
        instance.database.exec("update digests set title = 'After' where item_id = ?", id);
      },
      "tail",
    );

    assert.ok(exported.tails > 1, "the last slice was written again");
    const entries = await readyEntries(instance, exported);
    assert.deepEqual(manifestOf(entries)["filePasses"], [1]);
    await assertRestoredAlike(instance, entries, ROWS);
  });

  it("fails rather than keep an image saved meanwhile that is there but too short", async () => {
    const id = await paste(instance, "lost", { title: "Before" });
    const { images } = imagesOf(id, 1, 1, 10);

    for (const queued of ["update of state", "insert"]) {
      instance.database.exec(
        `create trigger "retry after ${queued}" after ${queued} on jobs when new.state = 'queued' and new.kind = 'export' begin update jobs set next_attempt_at = 0 where id = new.id; end`,
      );
    }

    const { status } = await exportChanging(instance, async () => {
      await storeImages(instance, { itemId: id, images });
      await Promise.all(
        images.map(({ key, bytes }) => instance.core.files.put(key, bytes.subarray(1))),
      );
    });

    assert.equal(status.state, "failed");
  });

  it("fails rather than run on for ever while the library keeps changing", async () => {
    const id = await paste(instance, "busy", { title: "Before" });
    const { status } = await exportChanging(
      instance,
      () => {
        instance.database.exec("update digests set title = title || '.' where item_id = ?", id);
      },
      "every",
    );

    assert.ok(status.state === "failed", status.state);
    assert.equal(status.failure, "library-busy");
  });
});
