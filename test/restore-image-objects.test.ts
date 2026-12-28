import assert from "node:assert/strict";

import { it } from "vitest";

import { cleanFiles } from "../src/core/compose/file-cleanup.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { paste } from "./library-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { entriesOf, zipOf } from "./zip-fixtures.ts";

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
  assert.equal(done.missingFiles, 1);
  assert.deepEqual(
    [0, 1].map((absent) =>
      target.database.rowCount("item_file_objects", "published=1 and absent=?", absent),
    ),
    [5, 1],
  );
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
