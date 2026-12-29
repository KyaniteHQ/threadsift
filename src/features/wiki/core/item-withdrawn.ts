import { eq, or, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { disagreementPins, itemsDisagreeProposals } from "../../../core/schema/schema.ts";
import { departingOverview } from "./topic-departure.ts";

export function wikiWithdrawn(db: Database, itemId: number) {
  const { before, ...departure } = departingOverview(db, itemId, sql`null`);
  const { fromItemId, intoItemId } = itemsDisagreeProposals;
  const { lowItemId, highItemId } = disagreementPins;

  return {
    ...departure,
    before: [
      ...before,
      db.delete(itemsDisagreeProposals).where(or(eq(fromItemId, itemId), eq(intoItemId, itemId))),
      db.delete(disagreementPins).where(or(eq(lowItemId, itemId), eq(highItemId, itemId))),
    ],
  };
}
