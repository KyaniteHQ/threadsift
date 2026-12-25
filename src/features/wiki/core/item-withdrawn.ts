import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { retiredAbout } from "./proposal-retire.ts";
import { departingOverview } from "./topic-departure.ts";

export function wikiWithdrawn(db: Database, itemId: number) {
  const { before, ...departure } = departingOverview(db, itemId, sql`null`);

  return {
    ...departure,
    before: [...before, ...STALE.itemDependents(db, itemId), ...retiredAbout(db, itemId)],
  };
}
