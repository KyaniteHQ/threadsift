import assert from "node:assert/strict";
import { it } from "node:test";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { folderMirror, paste } from "./library-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { entriesOf, zipOf } from "./zip-fixtures.ts";

for (const missing of [true, false]) {
  it(
    missing
      ? "keeps an absent image missing and advances past its Job number"
      : "serves, exports and mirrors the restored image under its logical name",
    async (t) => {
      const source = await fresh(t);
      const item = await paste(source, "picture", { title: "Image", noDigest: true });
      const job = 98_001;
      const staged = imagesOf(item, job, 1, 16);
      const [image] = staged.images;
      assert.ok(image !== undefined);
      await storeImages(source, staged);
      const entries = new Map(await entriesOf(await exportedZip(source)));
      const name = [...entries.keys()].find((key) => key.endsWith("/" + image.key));
      assert.ok(name !== undefined);
      if (missing) entries.delete(name);
      const target = await fresh(t);
      const done = await restoredVersion(target, zipOf(entries));
      assert.equal(done.missingFiles, Number(missing));
      await target.core.files.put(image.key, new Uint8Array([99]));
      const get = await target.request("/api/files/" + image.key);
      assert.equal(get.status, missing ? 404 : 200);
      await cleanFiles(target.core);
      if (missing) {
        assert.equal(
          target.database.rowCount("item_file_objects", "absent = 1 and published = 1"),
          1,
        );
        await paste(target, "after", { title: "Next" });
        assert.ok(target.database.rowCount("jobs", "id > ?", job) > 0);
        return;
      }
      assert.deepEqual(new Uint8Array(await get.arrayBuffer()), image.bytes);
      const again = await entriesOf(await exportedZip(target));
      assert.deepEqual([...again].find(([key]) => key.endsWith("/" + image.key))?.[1], image.bytes);
      using mirror = await folderMirror(target);
      assert.deepEqual(await mirror.storedBytes(image.key), image.bytes);
    },
  );
}

it("publishes mixed missing and stored pictures across successive file windows", async (t) => {
  const source = await fresh(t);
  const item = await paste(source, "windows", { title: "Pictures", noDigest: true });
  const staged = imagesOf(item, 96, 6, 2 * 1024 * 1024);
  await storeImages(source, staged);
  const entries = new Map(await entriesOf(await exportedZip(source)));
  const missing = staged.images[0];
  assert.ok(missing !== undefined);
  const name = [...entries.keys()].find((key) => key.endsWith("/" + missing.key));
  assert.ok(name !== undefined);
  entries.delete(name);
  const target = await fresh(t);
  const done = await restoredVersion(target, zipOf(entries));
  assert.deepEqual([done.files, done.missingFiles], [5, 1]);
  assert.equal(target.database.rowCount("item_file_objects", "published=1"), 6);
  await cleanFiles(target.core);
  await Promise.all(
    staged.images.map(async (image) => {
      const response = await target.request("/api/files/" + image.key);
      assert.equal(response.status, image === missing ? 404 : 200);
      if (image !== missing) {
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), image.bytes);
      }
    }),
  );
});
