import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempDisposableSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { pause } from "../src/core/contract/pause.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { VAULT_FILE_BYTES } from "../src/core/contract/vault-contract.ts";
import { VAULT_KINDS } from "../src/core/schema/vault-subject.ts";
import { accept } from "./accept-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import {
  bytesOfKey,
  imagesOf,
  movedToFile,
  postTextKey,
  storeImages,
} from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, pasteInOrder, until } from "./library-fixtures.ts";
import { keepLostHighlight, keepPassage } from "./lost-highlight-fixtures.ts";
import { proposeTopics, topicId } from "./topic-accept-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const SETTINGS = "/api/settings/obsidian";

const IMAGE_BYTES = 2 * 1024 * 1024;

const MINUTE_MS = 60_000;

const MONTH_MS = 31 * DAY_MS;

const RetrySchema = z.object({ subject: z.number(), parked: z.number() });

const pathOf = (key: string) => `Threadsift/${key}`;

const noteOf = (id: number) => pathOf(`items/${String(id)}/note-${String(id)}.md`);

describe("the Folder Vault mirror holds every file of the library, and none that the library no longer has", () => {
  let instance: Instance;
  let vault: ReturnType<typeof mkdtempDisposableSync>;

  beforeEach(async () => {
    vault = mkdtempDisposableSync(`${tmpdir()}/threadsift-mirror-`);
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    vault.remove();
  });

  const holds = (path: string) => existsSync(`${vault.path}/${path}`);

  const text = (path: string) => readFileSync(`${vault.path}/${path}`, "utf8");

  const connected = async () => {
    const saved = await instance.send("PUT", SETTINGS, { mode: "folder", folder: vault.path });

    assert.equal(saved.status, 200, saved.body);
  };

  const mirrored = () =>
    until(
      "every queued note is mirrored",
      async () => {
        await nextSweep(instance);

        return instance.database.rowCount("mirror_notes");
      },
      (queued) => queued === 0,
    );

  const waiting = () =>
    instance.database.rows(
      RetrySchema,
      "select subject_key as subject, retry_at > ? as parked from mirror_notes where kind = 'item'",
      Date.now(),
    );

  it("writes the images of an Item before its note, over more than one sweep when they are large", async () => {
    const large = await paste(instance, "large", { title: "Large" });
    const small = await paste(instance, "small", { title: "Small" });
    const { images } = imagesOf(large, 1, 5, IMAGE_BYTES);

    await storeImages(instance, { itemId: large, images });
    await connected();
    await nextSweep(instance);

    const first = images.filter(({ key }) => holds(pathOf(key)));

    assert.ok(first.length > 0 && first.length < images.length, String(first.length));
    assert.equal(holds(noteOf(large)), false);

    await mirrored();

    for (const { key, bytes } of images) {
      assert.ok(readFileSync(`${vault.path}/${pathOf(key)}`).equals(bytes), key);
    }

    assert.ok(holds(noteOf(large)));
    assert.ok(holds(noteOf(small)));
  });

  it("writes the images and the notes of several Items in one sweep", async () => {
    const ids = await pasteInOrder(
      instance,
      ["one", "two", "three"].map((slug) => [slug, { title: slug }] as const),
    );
    const staged = ids.map((id) => imagesOf(id, 1, 2, 1000));

    await Promise.all(staged.map((images) => storeImages(instance, images)));
    await connected();
    await nextSweep(instance);

    const paths = staged.flatMap(({ images }) => images.map(({ key }) => pathOf(key)));

    assert.deepEqual(
      [...paths, ...ids.map((id) => noteOf(id))].filter((path) => !holds(path)),
      [],
    );
  });

  const watchedReads = (prefix = "") => {
    const { files } = instance.core;
    const read = files.get.bind(files);
    const asked: Array<string> = [];
    let open = 0;
    let most = 0;

    vi.spyOn(files, "get").mockImplementation(async (key) => {
      if (!key.startsWith(prefix)) return read(key);

      asked.push(key);
      open += 1;
      most = Math.max(most, open);
      await pause(10, null);
      open -= 1;

      return read(key);
    });

    return { asked, most: () => most };
  };

  const staged = async (slugs: ReadonlyArray<string>, count: number, size: number) => {
    const ids = await pasteInOrder(
      instance,
      slugs.map((slug) => [slug, { title: slug }] as const),
    );
    const sets = ids.map((id) => imagesOf(id, 1, count, size));

    await Promise.all(sets.map((images) => storeImages(instance, images)));

    return sets;
  };

  const assertImages = ({ images }: Awaited<ReturnType<typeof staged>>[number]) => {
    for (const { key, bytes } of images) {
      assert.ok(readFileSync(`${vault.path}/${pathOf(key)}`).equals(bytes), key);
    }
  };

  it("reads six images at once, and in one sweep no more than the bytes it may write", async () => {
    const size = 500_000;
    const sets = await staged(["one", "two", "three", "four", "five"], 5, size);

    await connected();

    const reads = watchedReads();

    await nextSweep(instance);
    assert.equal(reads.most(), 6);
    assert.equal(reads.asked.length, Math.floor(VAULT_FILE_BYTES / size));
    await mirrored();
    sets.forEach((set) => {
      assertImages(set);
    });
  });

  it("parks only the Item whose image is missing, and gives its place to the images of the others", async () => {
    const [broken] = await staged(["one"], 4, IMAGE_BYTES);
    const [whole] = await staged(["two"], 3, IMAGE_BYTES);
    const missing = broken?.images[0]?.key;

    assert.ok(broken !== undefined && whole !== undefined && missing !== undefined);
    await instance.core.files.delete([missing]);
    await connected();

    const reads = watchedReads(`items/${String(whole.itemId)}/`);

    await nextSweep(instance);

    assert.deepEqual(waiting(), [{ subject: broken.itemId, parked: 1 }]);
    assert.equal(holds(noteOf(broken.itemId)), false);
    assertImages(whole);
    assert.ok(holds(noteOf(whole.itemId)));
    assert.equal(reads.asked.length, whole.images.length);
    assert.ok(reads.most() > 1);
  });

  it("saves what it has when the files of the Items are slow to read, and goes on in the next sweep", async () => {
    const ids = await pasteInOrder(
      instance,
      ["one", "two"].map((slug) => [slug, { title: slug }] as const),
    );

    await Promise.all(ids.map((id) => storeImages(instance, imagesOf(id, 1, 1, 1000))));
    await connected();

    const { files } = instance.core;
    const read = files.get.bind(files);
    const clock = performance.now.bind(performance);
    let slept = 0;

    vi.spyOn(performance, "now").mockImplementation(() => clock() + slept);
    vi.spyOn(files, "get").mockImplementation((key) => {
      slept += MINUTE_MS;

      return read(key);
    });

    const written = () => ids.map((id) => holds(noteOf(id)));

    await nextSweep(instance);
    assert.deepEqual(written(), [true, false]);
    await nextSweep(instance);
    assert.deepEqual(written(), [true, true]);
  });

  it("removes a text file that the Item no longer has, and keeps its note", async () => {
    const item = await paste(instance, "shrinks", { title: "Shrinks" });
    const file = pathOf(postTextKey(item));

    await movedToFile(instance, item, "A long line of post text.\n\n".repeat(50_000));
    await connected();
    await mirrored();
    assert.ok(holds(file));

    await paste(instance, "shrinks", { title: "Shrinks", postText: "Short again." });
    await mirrored();

    assert.equal(holds(file), false);
    assert.ok(text(noteOf(item)).includes("Short again."));
  });

  it("says in the note which Highlights the text no longer holds", async () => {
    const lost = await keepLostHighlight(instance, "lost", "gone", "a lost passage");

    await keepPassage(instance, lost.itemId, "a different passage");
    await connected();
    await mirrored();

    const [, highlighted = ""] = text(noteOf(lost.itemId)).split("## Highlights");

    assert.match(
      highlighted,
      /^\s+> a lost passage\s+\*The item’s text changed\.[^\n]+\s+> a different passage\s+##/u,
    );
  });

  it("mirrors the other Items while a stored file of one is missing, and that one after its next change", async () => {
    const broken = await paste(instance, "broken", { title: "Broken" });
    const whole = await paste(instance, "whole", { title: "Whole" });
    const key = postTextKey(broken);

    await movedToFile(instance, broken, "A long line of post text.\n\n".repeat(50_000));

    const bytes = await bytesOfKey(instance, key);

    await instance.core.files.delete([key]);
    await connected();
    await nextSweep(instance);

    assert.ok(holds(noteOf(whole)));
    assert.equal(holds(noteOf(broken)), false);
    assert.deepEqual(waiting(), [{ subject: broken, parked: 1 }]);

    await instance.core.files.put(key, bytes);

    const saved = await instance.send("PUT", `/api/items/${String(broken)}/note`, {
      body: "Try this one again.",
      revision: 0,
    });

    assert.equal(saved.status, 200, saved.body);
    await mirrored();

    assert.ok(text(noteOf(broken)).includes("Try this one again."));
    assert.ok(readFileSync(`${vault.path}/${pathOf(key)}`).equals(bytes));
  });

  it("brings a folder that was disconnected for a while back in line with the library", async () => {
    const removed = await paste(instance, "removed", { title: "Removed" });
    const renamed = await paste(instance, "renamed", { title: "Old title" });

    await connected();
    await mirrored();
    assert.equal((await instance.send("DELETE", SETTINGS)).status, 200);
    assert.equal((await instance.send("DELETE", `/api/items/${String(removed)}`)).status, 204);
    await paste(instance, "renamed", { title: "New title" });

    const added = await paste(instance, "added", { title: "Added" });

    assert.ok(holds(noteOf(removed)));
    await connected();
    await mirrored();

    assert.equal(holds(noteOf(removed)), false);
    assert.ok(text(noteOf(renamed)).includes("New title"));
    assert.ok(holds(noteOf(added)));
  });

  it("removes the page of a merged Topic, and lists a month in the Log once it has a page", async () => {
    const pasted = Date.now();

    await paste(instance, "stone", { title: "Stone", topic: "Stones" });
    await paste(instance, "rock", { title: "Rock", topic: "Rocks" });
    await connected();
    await mirrored();

    const [merged, kept] = ["Rocks", "Stones"].map((name) =>
      pathOf(`topics/topic-${String(topicId(instance, name))}.md`),
    );

    assert.ok(merged !== undefined && kept !== undefined);
    assert.ok(holds(merged));

    const proposal = proposeTopics(instance, ["Rocks", "Stones"]);
    const earlier = pasted - 2 * MONTH_MS;
    const decided = await atClock(
      () => earlier,
      () => accept(instance, proposal),
    );

    assert.equal(decided.status, 200, decided.body);
    await mirrored();

    assert.equal(holds(merged), false);
    assert.ok(text(kept).includes("Rock"));

    for (const at of [earlier, pasted]) {
      const month = new Date(at).toISOString().slice(0, "2026-11".length);

      assert.ok(holds(`Threadsift/log/${month}.md`), month);
      assert.ok(text("Threadsift/Log.md").includes(month), month);
    }
  });

  it("writes every note again after an update changed the format of the notes", async () => {
    await paste(instance, "format", { title: "Before", topic: "Rocks" });
    await connected();
    await mirrored();

    const notes = readdirSync(vault.path, { recursive: true, encoding: "utf8" }).filter((path) =>
      path.endsWith(".md"),
    );

    for (const note of notes) writeFileSync(`${vault.path}/${note}`, "the old layout");
    instance.database.exec("update vault_settings set item_note_format = 0");
    await mirrored();

    assert.ok(notes.length >= VAULT_KINDS.length, notes.join(", "));
    assert.deepEqual(
      notes.filter((note) => text(note) === "the old layout"),
      [],
    );
  });
});
