import { eq } from "drizzle-orm";

import { deletedUndigestedTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { sentTextCleared } from "../ai-tasks/ai-task-text.ts";
import { wokenBotWaits } from "../jobs/job-waiting.ts";
import type { Database } from "../kernel/database.ts";
import { written } from "../library-hold/change.ts";
import { aiTasks, digests, items } from "../schema/schema.ts";
import { markerCleared } from "./digest-marker.ts";
import { itemTagsRemoved } from "./item-tags.ts";
import { suppliedDropped } from "./supplied-digest.ts";

export function digestWithdrawn(db: Database, itemId: number) {
  return written([
    wokenBotWaits(db, { moved: { kind: "item-content", itemId }, now: Date.now() }),
    itemTagsRemoved(db, itemId),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    suppliedDropped(db, eq(items.id, itemId)),
    markerCleared(db, itemId),
    deletedUndigestedTasks(db, eq(aiTasks.itemId, itemId)),
    ...sentTextCleared(db, itemId),
  ]);
}
