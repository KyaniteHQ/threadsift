import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { holdsSentReply, sentRepliesCleared } from "../../../core/ai-tasks/ai-task-text.ts";
import { retiredExports } from "../../../core/export-runs/export-state.ts";
import { wokenTaskJobs } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import {
  overviewsDropped,
  removedFeatureRowsDropped,
} from "../../catalog/core/removed-feature-rows.ts";
import { relatedWithdrawn } from "../../related/core/related-links-dropped.ts";

export function dependentsWithdrawn(db: Database, itemId: number, now: number) {
  return {
    removedFeatures: removedFeatureRowsDropped(db, itemId),
    exports: beforeWrites(retiredExports(db, now)),
    related: relatedWithdrawn(db, itemId),
  };
}

export function replyCopiesWithdrawn(
  db: Database,
  itemId: number,
  gone: ReadonlyArray<string>,
  now: number,
) {
  const lost = holdsSentReply(itemId, gone);

  return {
    overviews: beforeWrites([overviewsDropped(db, itemId)]),
    exports: beforeWrites(retiredExports(db, now)),
    sent: beforeWrites([
      wokenTaskJobs(db, lost, now),
      supersededTasks(db, lost),
      sentRepliesCleared(db, itemId, gone),
    ]),
  };
}
