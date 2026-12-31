import { eq } from "drizzle-orm";

import { deletedTasks, supersededTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { readsItem } from "../ai-tasks/ai-task-state.ts";
import { closeMatchingJobs } from "../jobs/job-close.ts";
import { wokenBotReaders, wokenBotWaits } from "../jobs/job-waiting.ts";
import type { Database } from "../kernel/database.ts";
import { written } from "../library-hold/change.ts";
import { aiTasks, digests, items } from "../schema/schema.ts";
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
