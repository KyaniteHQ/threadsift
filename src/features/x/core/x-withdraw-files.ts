import { and, eq, isNotNull } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { removedExportObjects, retiredExportRuns } from "../../../core/kernel/export-retire.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryHoldRead, restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";

export type FilePorts = Pick<Ports, "db" | "files">;

class CleanupStopped extends Error {}

async function libraryOpen(db: Database): Promise<void> {
  if (await restoreHoldsLibrary(db)) throw new CleanupStopped("A Restore holds the library");
}

export function itemFileReads(db: Database, itemId: number) {
  return [
    db
      .select({ key: items.postTextKey })
      .from(items)
      .where(and(eq(items.id, itemId), isNotNull(items.postTextKey))),
    db
      .select({ key: media.fileKey })
      .from(media)
      .where(and(eq(media.itemId, itemId), isNotNull(media.fileKey))),
  ] as const;
}

function namedReads(db: Database, keys: ReadonlyArray<string>) {
  return [
    db
      .select({ key: items.postTextKey })
      .from(items)
      .where(and(among(items.postTextKey, keys), isNotNull(items.postTextKey))),
    db
      .select({ key: media.fileKey })
      .from(media)
      .where(and(among(media.fileKey, keys), isNotNull(media.fileKey))),
  ] as const;
}

export function keysRead(
  ...reads: ReadonlyArray<ReadonlyArray<Readonly<{ key: string | null }>>>
): ReadonlyArray<string> {
  return reads.flat().flatMap(({ key }) => (key === null ? [] : [key]));
}

export async function deletedFilesQuietly(
  ports: Readonly<FilePorts>,
  itemId: number,
  keys: ReadonlyArray<string>,
): Promise<void> {
  if (keys.length === 0) return;

  const { db, files } = ports;

  try {
    const [held, texts, images] = await db.batch([
      libraryHoldRead(db),
      ...namedReads(db, keys),
    ] as const);

    if (held.length > 0) return;

    const named = new Set(keysRead(texts, images));
    const doomed = keys.filter((key) => !named.has(key));

    if (doomed.length > 0) await files.delete(doomed);
  } catch (error) {
    logFailure("item-files-not-deleted", { itemId }, error);
  }
}

export async function removedRetiredQuietly(
  ports: Readonly<FilePorts>,
  page: () => boolean,
): Promise<void> {
  const { db, files } = ports;

  try {
    const [held, retired] = await db.batch([libraryHoldRead(db), retiredExportRuns(db)] as const);

    if (held.length > 0) return;

    await removedExportObjects(files, retired, async () => {
      if (!page()) throw new CleanupStopped("The invocation has no query left for another page");

      await libraryOpen(db);
    });
  } catch (error) {
    if (!(error instanceof CleanupStopped)) {
      logFailure("retired-export-objects-not-deleted", {}, error);
    }
  }
}
