import { and, desc, eq, sql } from "drizzle-orm";

import { DISAGREEMENTS_SHOWN } from "../../../core/contract/topic-overview-contract.ts";
import { hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import { disagreementInTopic } from "../../../core/digest-state/disagreement-sql.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { columnAs } from "../../../core/kernel/sql-expressions.ts";
import { disagreementPins } from "../../../core/schema/schema.ts";
import { firstDigest, firstItem, secondDigest, secondItem } from "./disagreement-rows.ts";
import type { TopicRef } from "./topic-coverage.ts";

export function shownDisagreementRows(db: Database, topicId: TopicRef) {
  return db
    .select({
      id: disagreementPins.id,
      reason: disagreementPins.reason,
      firstId: columnAs(firstItem.id, "first_id"),
      firstTitle: columnAs(firstDigest.title, "first_title"),
      secondId: columnAs(secondItem.id, "second_id"),
      secondTitle: columnAs(secondDigest.title, "second_title"),
    })
    .from(disagreementPins)
    .innerJoin(firstItem, eq(firstItem.id, disagreementPins.lowItemId))
    .innerJoin(secondItem, eq(secondItem.id, disagreementPins.highItemId))
    .innerJoin(firstDigest, eq(firstDigest.itemId, firstItem.id))
    .innerJoin(secondDigest, eq(secondDigest.itemId, secondItem.id))
    .where(
      and(
        disagreementInTopic(topicId),
        sql`not ${hasAheadDigest(firstItem.id)}`,
        sql`not ${hasAheadDigest(secondItem.id)}`,
      ),
    )
    .orderBy(desc(disagreementPins.createdAt), desc(disagreementPins.id))
    .limit(DISAGREEMENTS_SHOWN);
}

type DisagreementRow = Awaited<ReturnType<typeof shownDisagreementRows>>[number];

function pairOf({ firstId, firstTitle, secondId, secondTitle }: Readonly<DisagreementRow>) {
  return [
    { id: firstId, title: firstTitle },
    { id: secondId, title: secondTitle },
  ] as const;
}

export function shownDisagreements(rows: ReadonlyArray<DisagreementRow>) {
  return rows.map((row) => ({ id: row.id, reason: row.reason, items: pairOf(row) }));
}
