import { eq, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import {
  disagreementPins,
  items,
  itemsDisagreeProposals,
  overviewGapProposals,
} from "../../../core/schema/schema.ts";
import { removedOpen, subjectsRemoved, whereSubject } from "./proposal-lifecycle.ts";

export function retiredAbout(db: Database, itemId: number): ReadonlyArray<BatchItem<"sqlite">> {
  const topic = sql`(select member.topic_id from ${items} as member where member.id = ${itemId})`;

  return [
    subjectsRemoved(db, {
      kind: "items-disagree",
      where:
        or(
          eq(itemsDisagreeProposals.fromItemId, itemId),
          eq(itemsDisagreeProposals.intoItemId, itemId),
        ) ?? sql`0`,
    }),
    removedOpen(
      db,
      "overview-gap",
      whereSubject("overview-gap", sql`${overviewGapProposals.topicId} = ${topic}`),
    ),
    db
      .delete(disagreementPins)
      .where(or(eq(disagreementPins.lowItemId, itemId), eq(disagreementPins.highItemId, itemId))),
  ];
}
