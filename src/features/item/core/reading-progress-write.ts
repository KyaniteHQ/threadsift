import { and, eq, or, sql } from "drizzle-orm";

import { READING_PROGRESS_MAX } from "../../../core/contract/reading-progress.ts";
import type { ReadingProgressRequest } from "../../../core/contract/reading-progress.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { heldBatch } from "../../../core/kernel/restore-hold.ts";
import { IS_READ, items } from "../../../core/kernel/schema.ts";
import { itemRead } from "./item-selection.ts";
import { unchangedSince, writtenAtRevision } from "./revision-write.ts";
import type { RevisionWrite } from "./revision-write.ts";

export function setReadingProgress(
  db: Database,
  id: number,
  { percent, readToEnd, database, revision, itemRevision }: Readonly<ReadingProgressRequest>,
): Promise<RevisionWrite> {
  const itemId = eq(items.id, id);
  const completes = percent === READING_PROGRESS_MAX || readToEnd === true;
  const measurable = percent === null && !completes ? sql`1` : HOLDS_CONTENT;
  const changes = or(
    sql`${items.readingProgress} is not ${percent}`,
    completes ? eq(items.readToEnd, false) : undefined,
  );

  return writtenAtRevision(db, id, database, async () => {
    const written = await heldBatch(
      db,
      [
        db
          .update(items)
          .set({ readingProgress: percent, readToEnd: completes ? true : IS_READ })
          .where(and(itemId, changes)),
        itemRead(db, itemId),
      ] as const,
      itemRevision === undefined
        ? sql`0`
        : sql`${unchangedSince(id, itemRevision, database)} and exists (select 1 from ${items} where ${itemId} and ${items.generation} = ${revision} and ${measurable})`,
    );

    return written?.[1][0] ?? null;
  });
}
