import { eq, not, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import {
  disagreementPins,
  hasSubject,
  items,
  itemsDisagreeProposals,
  overviewGapProposals,
  proposals,
} from "../../../core/kernel/schema.ts";

export function retiredAbout(db: Database, itemId: number): ReadonlyArray<BatchItem<"sqlite">> {
  const topic = sql`(select member.topic_id from ${items} as member where member.id = ${itemId})`;

  return [
    db
      .delete(itemsDisagreeProposals)
      .where(
        or(
          eq(itemsDisagreeProposals.fromItemId, itemId),
          eq(itemsDisagreeProposals.intoItemId, itemId),
        ),
      ),
    db.delete(overviewGapProposals).where(sql`${overviewGapProposals.topicId} = ${topic}`),
    db
      .delete(disagreementPins)
      .where(or(eq(disagreementPins.lowItemId, itemId), eq(disagreementPins.highItemId, itemId))),
    db.delete(proposals).where(not(hasSubject())),
  ];
}
