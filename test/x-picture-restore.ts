import assert from "node:assert/strict";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { readLocation } from "./restore-file-location.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, rootOf, withoutEntry, zipOf } from "./zip-fixtures.ts";

export async function restoredWithout(source: Instance, fileKey: string): Promise<Instance> {
  const entries = await entriesOf(await exportedZip(source));
  const target = await Instance.start({ secretKey: SECRET_KEY });

  await target.setUp();
  await startedRestore(target, zipOf(withoutEntry(entries, `${rootOf(entries)}${fileKey}`)));
  await restoredDone(target);

  return target;
}

export async function assertRestoredPicture(target: Instance, itemId: number, kept: string) {
  const location = await readLocation(target.core.db, kept);
  assert.ok(location !== null && location.startsWith("objects/"));
  assert.deepEqual(await listedKeys(target.core.files, "objects/" + String(itemId) + "/"), [
    location,
  ]);
}
