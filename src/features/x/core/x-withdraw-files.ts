import { and, eq, isNotNull } from "drizzle-orm";

import {
  removedExportObjects,
  retiredExportRuns,
} from "../../../core/export-runs/export-retire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { libraryHoldRead, restoreHoldsLibrary } from "../../../core/library-hold/restore-hold.ts";
import { items, media } from "../../../core/schema/schema.ts";
import {
  unreferenced,
  copiesOf,
  capturedFiles,
} from "../../../core/stored-files/item-file-objects.ts";

type FilePorts = Pick<Ports, "db" | "files">;

class LibraryHeld extends Error {}

async function libraryOpen(db: Database): Promise<void> {
  if (await restoreHoldsLibrary(db)) throw new LibraryHeld("A Restore holds the library");
}

export function itemFileKeys(db: Database, itemId: number): Change<ReadonlyArray<string>> {
  const copies = copiesOf(db, itemId);
  const texts = db
    .select({ key: items.postTextKey })
    .from(items)
    .where(and(eq(items.id, itemId), isNotNull(items.postTextKey)));
  const images = db
    .select({ key: media.fileKey })
    .from(media)
    .where(and(eq(media.itemId, itemId), isNotNull(media.fileKey)));

  return {
    before: [copies, texts, images],
    writes: [],
    read: (resultOf) =>
      capturedFiles(
        [...resultOf(texts), ...resultOf(images)].flatMap(({ key }) => key ?? []),
        resultOf(copies),
      ),
  };
}

export async function deletedFilesQuietly(
  ports: Readonly<FilePorts>,
  itemId: number,
  keys: ReadonlyArray<string>,
): Promise<void> {
  if (keys.length === 0) return;

  const { db, files } = ports;

  await bestEffort({ event: "item-files-not-deleted", fields: { itemId } }, async () => {
    const doomed = await unreferenced(db, keys);

    if (doomed.length > 0) await files.delete(doomed);
  });
}

export async function removedRetiredQuietly(ports: Readonly<FilePorts>): Promise<void> {
  const { db, files } = ports;

  await bestEffort({ event: "retired-export-objects-not-deleted", fields: {} }, async () => {
    const [held, retired] = await db.batch([libraryHoldRead(db), retiredExportRuns(db)] as const);

    if (held.length > 0) return;

    try {
      await removedExportObjects(files, retired, () => libraryOpen(db));
    } catch (error) {
      if (!(error instanceof LibraryHeld)) throw error;
    }
  });
}
