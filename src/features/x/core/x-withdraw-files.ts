import { and, eq, isNotNull } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items, media } from "../../../core/schema/schema.ts";
import { deleteUnreferenced } from "../../../core/stored-files/file-removal.ts";
import { capturedFiles, copiesOf } from "../../../core/stored-files/item-file-objects.ts";

type FilePorts = Pick<Ports, "db" | "files">;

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

  await bestEffort({ event: "item-files-not-deleted", fields: { itemId } }, () =>
    deleteUnreferenced(ports, keys),
  );
}
