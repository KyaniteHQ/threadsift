import { sentRepliesCleared } from "../../../core/ai-tasks/ai-task-rows.ts";
import { retiredExports } from "../../../core/export-runs/export-retire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites, written } from "../../../core/library-hold/change.ts";
import { itemLogDropped } from "../../../core/log/log-writes.ts";
import { relatedWithdrawn } from "../../related/core/related-links-dropped.ts";
import { wikiWithdrawn } from "../../wiki/core/item-withdrawn.ts";

export function dependentsWithdrawn(db: Database, itemId: number, now: number) {
  return {
    wiki: wikiWithdrawn(db, itemId),
    exports: beforeWrites(retiredExports(db, now)),
    log: written([itemLogDropped(db, itemId)]),
    related: relatedWithdrawn(db, itemId),
  };
}

export function replyCopiesWithdrawn(
  db: Database,
  itemId: number,
  gone: ReadonlyArray<string>,
  now: number,
) {
  return {
    exports: beforeWrites(retiredExports(db, now)),
    sent: beforeWrites([sentRepliesCleared(db, itemId, gone)]),
  };
}
