import { and, desc, eq, sql } from "drizzle-orm";

import { DISAGREEMENTS_SHOWN } from "../../../core/contract/topic-overview-contract.ts";
import { disagreementInTopic } from "../../../core/digest-state/disagreement-sql.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { disagreementPins } from "../../../core/schema/schema.ts";
import { firstDigest, firstItem, secondDigest, secondItem } from "./disagreement-rows.ts";
import type { TopicRef } from "./topic-coverage.ts";

interface Cursor {
  readonly at: number;
  readonly id: number;
}

function disagreementRows(
  db: Database,
  topicId: TopicRef,
  { cursor, limit }: Readonly<{ cursor: Cursor | null; limit: number }>,
) {
  return db
    .select({
      id: disagreementPins.id,
      at: disagreementPins.createdAt,
      reason: disagreementPins.reason,
      firstId: sql`${firstItem.id}`.mapWith(firstItem.id).as("first_id"),
      firstTitle: sql`${firstDigest.title}`.mapWith(firstDigest.title).as("first_title"),
      secondId: sql`${secondItem.id}`.mapWith(secondItem.id).as("second_id"),
      secondTitle: sql`${secondDigest.title}`.mapWith(secondDigest.title).as("second_title"),
    })
    .from(disagreementPins)
    .innerJoin(firstItem, eq(firstItem.id, disagreementPins.lowItemId))
    .innerJoin(secondItem, eq(secondItem.id, disagreementPins.highItemId))
    .innerJoin(firstDigest, eq(firstDigest.itemId, firstItem.id))
    .innerJoin(secondDigest, eq(secondDigest.itemId, secondItem.id))
    .where(
      and(
        disagreementInTopic(topicId),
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

export async function disagreementPage(
  db: Database,
  topicId: number,
  page: Readonly<{ cursor: Cursor | null; limit: number }>,
) {
  const rows = await disagreementRows(db, topicId, page);

  return rows.map((row) => ({
    id: row.id,
    at: row.at,
    reason: row.reason,
    items: pairOf(row),
  }));
}

export function shownDisagreementRows(db: Database, topicId: TopicRef) {
  return disagreementRows(db, topicId, { cursor: null, limit: DISAGREEMENTS_SHOWN });
}

export function shownDisagreements(rows: ReadonlyArray<DisagreementRow>) {
  return rows.map((row) => ({ id: row.id, reason: row.reason, items: pairOf(row) }));
}
