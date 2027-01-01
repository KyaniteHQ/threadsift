import { and, eq, gt, sql } from "drizzle-orm";

import { deletedTasks, supersededTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { readsItem } from "../ai-tasks/ai-task-state.ts";
import { closeMatchingJobs } from "../jobs/job-close.ts";
import { wokenBotReaders, wokenBotWaits } from "../jobs/job-waiting.ts";
import type { Database } from "../kernel/database.ts";
import { among } from "../kernel/sql-expressions.ts";
import { written } from "../library-hold/change.ts";
import { aiTasks, digests, items, threadComments } from "../schema/schema.ts";
import { markerCleared } from "./digest-marker.ts";
import { itemTagsRemoved } from "./item-tags.ts";
import { DROP_SUPPLIED, suppliedChanged } from "./supplied-digest.ts";
import type { SuppliedChange } from "./supplied-digest.ts";
import { tidiedItemDropped } from "./tidying-rows.ts";

export function digestWithdrawn(
  db: Database,
  itemId: number,
  supplied: Readonly<SuppliedChange> = DROP_SUPPLIED,
) {
  const now = Date.now();

  return written([
    wokenBotWaits(db, { moved: { kind: "item-content", itemId }, now }),
    wokenBotReaders(db, itemId, now),
    supersededTasks(db, readsItem(itemId)),
    tidiedItemDropped(db, itemId),
    itemTagsRemoved(db, itemId),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    ...suppliedChanged(db, eq(items.id, itemId), supplied),
    markerCleared(db, itemId),
    ...closeMatchingJobs(db, { kind: "tidy", itemId }),
    deletedTasks(db, eq(aiTasks.itemId, itemId)),
  ]);
}

export function readCommentsWithdrawn(
  db: Database,
  itemId: number,
  commentIds: ReadonlyArray<string>,
) {
  const read = sql`exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${itemId} and ${threadComments.generation} = ${digests.generation} and ${threadComments.eligible} = 1 and ${among(sql`+${threadComments.id}`, commentIds)})`;

  return db
    .update(digests)
    .set({ commentsRead: null })
    .where(and(eq(digests.itemId, itemId), gt(digests.commentsRead, 0), read));
}
