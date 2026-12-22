import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { eq, sql } from "drizzle-orm";

import { restorePartKey } from "../src/core/contract/file-keys.ts";
import { RESTORE_PART_BYTES } from "../src/core/contract/limits.ts";
import { entering, partsOf } from "../src/core/contract/restore-contract.ts";
import { enqueueRows } from "../src/core/kernel/job-rows.ts";
import { restoreRuns } from "../src/core/kernel/schema.ts";
import { clearedAtStart } from "../src/features/restore/core/restore-start-clearing.ts";
import { openingRestoreJob } from "../src/features/restore/core/restore-unit.ts";
import type { Instance } from "./instance.ts";

export async function legacyUpload(instance: Instance, zip: Uint8Array) {
  const { db, files } = instance.core;
  const now = Date.now();
  const parts = partsOf(zip.length);
  const [created] = await db
    .insert(restoreRuns)
    .values({
      state: "uploading",
      bytes: zip.length,
      parts,
      partBytes: RESTORE_PART_BYTES,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: restoreRuns.id });
  if (created === undefined) throw new Error("The legacy upload was not inserted");
  const { id } = created;
  await Promise.all(
    Array.from({ length: parts }, (_, at) =>
      files.put(
        restorePartKey(id, at + 1),
        zip.subarray(at * RESTORE_PART_BYTES, (at + 1) * RESTORE_PART_BYTES),
      ),
    ),
  );
  return id;
}

export async function runningLegacyRestore(instance: Instance, zip: Uint8Array) {
  const id = await legacyUpload(instance, zip);
  const { db } = instance.core;
  const scope = eq(restoreRuns.id, id);
  const [jobs] = await db.batch([
    openingRestoreJob(db, scope),
    ...clearedAtStart(db, sql`true`),
    db
      .update(restoreRuns)
      .set({ state: "running", updatedAt: Date.now(), ...entering("check") })
      .where(scope),
  ]);
  await enqueueRows(instance.core, jobs);
  return id;
}

function itemFilesPath(instance: Instance): string {
  return join(dirname(instance.databaseFile), "data", "files", "items");
}

const heldItemFilesPath = (instance: Instance): string => `${itemFilesPath(instance)}.held`;

export function blockItemFiles(instance: Instance): void {
  const path = itemFilesPath(instance);

  mkdirSync(dirname(path), { recursive: true });

  if (statSync(path, { throwIfNoEntry: false })?.isDirectory() === true) {
    renameSync(path, heldItemFilesPath(instance));
  }

  writeFileSync(path, "");
}

export function unblockItemFiles(instance: Instance): void {
  const path = itemFilesPath(instance);

  if (statSync(path, { throwIfNoEntry: false })?.isFile() === true) rmSync(path);

  if (existsSync(heldItemFilesPath(instance))) {
    renameSync(heldItemFilesPath(instance), itemFilesPath(instance));
  }
}
