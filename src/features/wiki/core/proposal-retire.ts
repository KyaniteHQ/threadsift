import { eq, not, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import {
  hasSubject,
  items,
  itemsDisagreeProposals,
  overviewGapProposals,
  pins,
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
      .delete(pins)
      .where(
        sql`${pins.kind} = 'items-disagree' and (${pins.fromItemId} = ${itemId} or ${pins.intoItemId} = ${itemId})`,
      ),
    db.delete(proposals).where(not(hasSubject())),
  ];
}
