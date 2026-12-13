import { and, eq, isNotNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { removedRetiredObjects } from "../../../core/kernel/export-retire.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";

export type FilePorts = Pick<Ports, "db" | "files">;

class LibraryHeld extends Error {}

async function libraryOpen(db: Database): Promise<void> {
  if (await restoreHoldsLibrary(db)) throw new LibraryHeld("A Restore holds the library");
}

async function namedKeys(
  db: Database,
  text: SQL | undefined,
  image: SQL | undefined,
): Promise<ReadonlyArray<string>> {
  const [texts, images] = await db.batch([
    db
      .select({ key: items.postTextKey })
      .from(items)
      .where(and(text, isNotNull(items.postTextKey))),
    db
      .select({ key: media.fileKey })
      .from(media)
      .where(and(image, isNotNull(media.fileKey))),
  ]);

  return [...texts, ...images].flatMap(({ key }) => (key === null ? [] : [key]));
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
  const { db, files } = ports;

  try {
    await libraryOpen(db);

    if (keys.length > 0) {
      const named = new Set(
        await namedKeys(db, among(items.postTextKey, keys), among(media.fileKey, keys)),
      );
      const doomed = keys.filter((key) => !named.has(key));

      if (doomed.length > 0) await files.delete(doomed);
    }

    await libraryOpen(db);
    await removedRetiredObjects(ports, () => libraryOpen(db));
  } catch (error) {
    if (!(error instanceof LibraryHeld)) logFailure("item-files-not-deleted", { itemId }, error);
  }
}
