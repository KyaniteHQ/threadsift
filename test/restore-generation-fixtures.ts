import assert from "node:assert/strict";

import type { TestContext } from "vitest";

import { exportedZip } from "./export-restore-fixtures.ts";
import { movedToFile, storedItemKeys } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { filedXItem } from "./x-withdraw-fixtures.ts";

export async function restoredVersion(instance: Instance, zip: Uint8Array) {
  await startedRestore(instance, zip);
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
