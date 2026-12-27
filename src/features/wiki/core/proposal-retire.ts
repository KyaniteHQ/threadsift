import { eq, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import {
  disagreementPins,
  itemsDisagreeProposals,
  overviewGapProposals,
} from "../../../core/schema/schema.ts";
import { removedOpen, subjectsRemoved, whereSubject } from "./proposal-lifecycle.ts";
import { topicOf } from "./topic-departure.ts";

export function retiredAbout(db: Database, itemId: number): ReadonlyArray<BatchItem<"sqlite">> {
  const topic = topicOf(itemId);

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
