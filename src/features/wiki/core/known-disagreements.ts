import { and, desc, eq, sql } from "drizzle-orm";

import { DISAGREEMENTS_SHOWN } from "../../../core/contract/topic-overview-contract.ts";
import { hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { DigestRule } from "../../../core/digest-state/digest-stored.ts";
import { disagreementInTopic } from "../../../core/digest-state/disagreement-sql.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { columnAs } from "../../../core/kernel/sql-expressions.ts";
import { disagreementPins } from "../../../core/schema/schema.ts";
import { firstDigest, firstItem, secondDigest, secondItem } from "./disagreement-rows.ts";
import type { TopicRef } from "./topic-coverage.ts";

interface Cursor {
  readonly at: number;
  readonly id: number;
}

interface Page {
  readonly cursor: Cursor | null;
  readonly limit: number;
}

function disagreementRows(
  db: Database,
  topicId: TopicRef,
  rule: DigestRule,
  { cursor, limit }: Readonly<Page>,
) {
  return db
    .select({
      id: disagreementPins.id,
      at: disagreementPins.createdAt,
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
        rule === "current" ? sql`not ${hasAheadDigest(firstItem.id)}` : undefined,
        rule === "current" ? sql`not ${hasAheadDigest(secondItem.id)}` : undefined,
        cursor === null
          ? undefined
          : sql`(${disagreementPins.createdAt}, ${disagreementPins.id}) < (${cursor.at}, ${cursor.id})`,
      ),
    )
    .orderBy(desc(disagreementPins.createdAt), desc(disagreementPins.id))
    .limit(limit);
}

type DisagreementRow = Awaited<ReturnType<typeof disagreementRows>>[number];

function pairOf({ firstId, firstTitle, secondId, secondTitle }: Readonly<DisagreementRow>) {
  return [
    { id: firstId, title: firstTitle },
    { id: secondId, title: secondTitle },
  ] as const;
}

export async function disagreementPage(db: Database, topicId: number, page: Readonly<Page>) {
  const rows = await disagreementRows(db, topicId, "stored", page);

  return rows.map((row) => ({
    id: row.id,
    at: row.at,
    reason: row.reason,
    items: pairOf(row),
  }));
}

export function shownDisagreementRows(db: Database, topicId: TopicRef) {
  return disagreementRows(db, topicId, "current", { cursor: null, limit: DISAGREEMENTS_SHOWN });
}

export function shownDisagreements(rows: ReadonlyArray<DisagreementRow>) {
  return rows.map((row) => ({ id: row.id, reason: row.reason, items: pairOf(row) }));
}
