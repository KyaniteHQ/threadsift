import { and, eq } from "drizzle-orm";

import type { ReadMarkRequest } from "../../../core/contract/reading-progress.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch } from "../../../core/library-hold/restore-hold.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { itemRead } from "./item-selection.ts";
import { revisionRaised } from "./revision-raised.ts";
import { unchangedSince, writtenAtRevision } from "./revision-write.ts";
import type { RevisionWrite } from "./revision-write.ts";

const MARKED_READ = { readToEnd: true };

const MARKED_UNREAD = { readToEnd: false, readingProgress: null };

export function markItem(
  db: Database,
  id: number,
  { read, itemRevision }: Readonly<ReadMarkRequest>,
  shown: ShownLibrary,
): Promise<RevisionWrite> {
  const itemId = eq(items.id, id);

  return writtenAtRevision(db, id, shown, async () => {
    const written = await heldBatch(
      db,
      [
        db
          .update(items)
          .set(read ? MARKED_READ : MARKED_UNREAD)
          .where(and(itemId, read ? eq(items.readToEnd, false) : eq(items.readToEnd, true))),
        revisionRaised(db, eq(itemRevisions.itemId, id)),
        itemRead(db, { id }),
      ] as const,
      unchangedSince(id, itemRevision, shown),
    );

    return written?.[2][0] ?? null;
  });
}
