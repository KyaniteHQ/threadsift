import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ITEM_IMAGES_MAX } from "../src/core/contract/image-rules.ts";
import { scanMarkdown } from "../src/core/kernel/markdown-images.ts";
import { prepareMedia } from "../src/features/media/core/article-images.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { PNG_BASE64, namedItem, pictured, picturesOf, replied } from "./x-picture-fixtures.ts";
import { assertRestoredPicture, restoredWithout } from "./x-picture-restore.ts";
import { quoting } from "./x-verify-job-fixtures.ts";

const idAt = (offset: number) => String(1_900_000_000_000_000_100n + BigInt(offset));

describe("an X Item keeps its photos apart from the pictures of its authors", () => {
  let instance: Instance;
  let target: Instance | null = null;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(async () => {
    await target?.close();
    await instance.close();
  });

  const gone = (id: string) => appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());

  it("keeps the 20 places of the photos when the authors have pictures, and gives a picture that failed to download a row of its own", async () => {
    const photos = Array.from(
      { length: ITEM_IMAGES_MAX + 1 },
      (_, at) => `data:image/png;n=${String(at)};base64,${PNG_BASE64}`,
    );
    const postText = photos.map((photo) => `![](<${photo}>)`).join("\n\n");
    const pictures = ["first", "second"].map((name) => `https://pictures.invalid/${name}.png`);
    const { rows } = await prepareMedia(
      instance.core,
      "items/999999/img-1-1-",
      {
        postText,
        videos: [],
        images: scanMarkdown(postText, false).images,
        pictures,
        url: "https://x.com/",
        rules: { stopAt: () => false, unsaved: null },
      },
      AbortSignal.timeout(20_000),
    );

    assert.deepEqual(
      rows
        .toSorted((one, other) => one.position - other.position)
        .map(({ role, outcome, position }) => [role, outcome, position]),
      [
        ...Array.from({ length: ITEM_IMAGES_MAX }, (_, at) => ["photo", "stored", at]),
        ...pictures.map((_, at) => ["author-picture", "failed", ITEM_IMAGES_MAX + at]),
      ],
    );
  });

  it("removes the row and the stored picture of an author whose only post X reports gone, and keeps the others", async () => {
    const itemId = await namedItem(instance, idAt(0), quoting(idAt(0), idAt(-10)).value);
    const kept = await pictured(instance, itemId, "someone");

    await pictured(instance, itemId, "carol");
    assert.deepEqual(await gone(idAt(-10)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [["someone", kept, null]],
      files: [kept],
      routes: ["someone"],
      mediaRows: 1,
    });
  });

  it("removes the row and the stored picture of the author of a reply that X reports gone when nothing else in the Item is theirs", async () => {
    const itemId = await namedItem(instance, idAt(20), replied(idAt(20), ["bob", "dave"]));
    const kept = await pictured(instance, itemId, "dave");

    await pictured(instance, itemId, "bob");
    assert.deepEqual(await gone(idAt(21)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [
        ["dave", kept, null],
        ["someone", null, null],
      ],
      files: [kept],
      routes: ["dave"],
      mediaRows: 1,
    });
  });

  it("keeps the stored picture that an author who stays shares with the author of a reply that X reports gone", async () => {
    const itemId = await namedItem(instance, idAt(80), replied(idAt(80), ["bob", "dave"]));
    const kept = await pictured(instance, itemId, "dave");

    instance.database.exec(
      "update x_authors set picture_media_id = (select id from media where file_key = ?) where item_id = ? and handle = 'bob'",
      kept,
      itemId,
    );
    assert.deepEqual(await gone(idAt(81)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [
        ["dave", kept, null],
        ["someone", null, null],
      ],
      files: [kept],
      routes: ["dave"],
      mediaRows: 1,
    });
  });

  it("removes the row and the stored picture of an author whose only reply was in the thread that a cut drops", async () => {
    const root = idAt(40);
    const { value } = quoting(root, idAt(30));
    const later = { ...value, replies: replied(root, ["bob"]).replies };
    const itemId = await namedItem(instance, root, replied(root, ["carol"]), true);

    await namedItem(instance, root, later);
    await pictured(instance, itemId, "carol");
    assert.deepEqual(await gone(idAt(30)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [
        ["bob", null, null],
        ["someone", null, null],
      ],
      files: [],
      routes: [],
      mediaRows: 0,
    });
  });

  it("marks an author picture whose file the zip lacks as not stored, and the Reader shows no picture for it", async () => {
    const itemId = await namedItem(instance, idAt(60), quoting(idAt(60), idAt(50)).value);
    const lost = await pictured(instance, itemId, "someone");
    const kept = await pictured(instance, itemId, "carol");

    target = await restoredWithout(instance, lost);
    await assertRestoredPicture(target, itemId, kept);

    assert.deepEqual(await picturesOf(target, itemId), {
      rows: [
        ["carol", kept, null],
        ["someone", null, "file-missing"],
      ],
      files: [],
      routes: ["carol"],
      mediaRows: 2,
    });
  });
});
