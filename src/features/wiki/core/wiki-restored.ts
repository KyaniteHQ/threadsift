import type { Database } from "../../../core/kernel/database.ts";
import { reopenedMerges } from "./proposal-lifecycle.ts";
import { restoredOverviews } from "./topic-departure.ts";

export function restoredWiki(db: Database) {
  return [reopenedMerges(db), restoredOverviews(db)] as const;
}
