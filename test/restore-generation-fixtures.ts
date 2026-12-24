import assert from "node:assert/strict";

import type { TestContext } from "vitest";

import { RESTORE_PART_BYTES } from "../src/core/contract/limits.ts";
import { restoreRuns } from "../src/core/kernel/schema.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { movedToFile, storedItemKeys } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { putPart, restoredDone } from "./restore-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { filedXItem } from "./x-withdraw-fixtures.ts";

export async function versionedUpload(
  instance: Instance,
  zip: Uint8Array,
  partBytes: number = RESTORE_PART_BYTES,
) {
  const now = Date.now();
  const parts = Math.ceil(zip.length / partBytes);
  const [created] = await instance.core.db
    .insert(restoreRuns)
    .values({
      state: "uploading",
      partManifest: "{}",
      bytes: zip.length,
      parts,
      partBytes,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: restoreRuns.id });
  assert.ok(created !== undefined);
  const { id } = created;
  await Promise.all(
    Array.from({ length: parts }, async (_, at) => {
      const part = zip.subarray(at * partBytes, (at + 1) * partBytes);
      assert.equal((await putPart(instance, id, part, at + 1)).status, 204);
    }),
  );
  return id;
}

export async function restoredVersion(instance: Instance, zip: Uint8Array) {
  const id = await versionedUpload(instance, zip);
  assert.equal((await instance.send("POST", `/api/restore/${String(id)}/start`)).status, 202);
  return restoredDone(instance);
}

export async function fresh(t: TestContext) {
  const instance = await Instance.start();
  t.onTestFinished(() => instance.close());
  await instance.setUp();
  return instance;
}

export const text = "sun ".repeat(251_000);

export async function savedText(instance: Instance) {
  const id = await paste(instance, "sole", { title: "Only", noDigest: true });
  await movedToFile(instance, id, text);
  const [key] = await storedItemKeys(instance);
  assert.ok(key !== undefined);

  return { id, key, zip: await exportedZip(instance) };
}

export async function savedX(target: Instance) {
  const status = "1010000000000000044";
  const id = await filedXItem(target, insertedXItem(target, status));
  const zip = await exportedZip(target);
  const [key] = await storedItemKeys(target);
  assert.ok(key !== undefined);
  return { status, id, key, zip };
}
