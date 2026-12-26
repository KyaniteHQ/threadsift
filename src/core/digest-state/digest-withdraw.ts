import { eq } from "drizzle-orm";

import { deletedUndigestedTasks, supersededTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { readsItem } from "../ai-tasks/ai-task-state.ts";
import { sentTextCleared } from "../ai-tasks/ai-task-text.ts";
import { wokenBotReaders, wokenBotWaits } from "../jobs/job-waiting.ts";
import type { Database } from "../kernel/database.ts";
import { written } from "../library-hold/change.ts";
import { aiTasks, digests, items } from "../schema/schema.ts";
import { markerCleared } from "./digest-marker.ts";
import { itemTagsRemoved } from "./item-tags.ts";
import { suppliedDropped } from "./supplied-digest.ts";

export function digestWithdrawn(db: Database, itemId: number) {
  const now = Date.now();

  return written([
    wokenBotWaits(db, { moved: { kind: "item-content", itemId }, now }),
    wokenBotReaders(db, itemId, now),
    supersededTasks(db, readsItem(itemId)),
    itemTagsRemoved(db, itemId),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    suppliedDropped(db, eq(items.id, itemId)),
    markerCleared(db, itemId),
    deletedUndigestedTasks(db, eq(aiTasks.itemId, itemId)),
    ...sentTextCleared(db, itemId),
  ]);
}
