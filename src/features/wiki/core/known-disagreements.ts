import { and, desc, eq, sql } from "drizzle-orm";

import { DISAGREEMENTS_SHOWN } from "../../../core/contract/topic-overview-contract.ts";
import { disagreementInTopic } from "../../../core/digest-state/disagreement-sql.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { disagreementPins } from "../../../core/schema/schema.ts";
import { firstDigest, firstItem, secondDigest, secondItem } from "./disagreement-rows.ts";

interface Cursor {
  readonly at: number;
  readonly id: number;
}

export async function disagreementPage(
  db: Database,
  topicId: number,
  { cursor, limit }: Readonly<{ cursor: Cursor | null; limit: number }>,
) {
  const rows = await db
    .select({
      id: disagreementPins.id,
      at: disagreementPins.createdAt,
      reason: disagreementPins.reason,
      firstId: firstItem.id,
      firstTitle: firstDigest.title,
      secondId: secondItem.id,
      secondTitle: secondDigest.title,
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

  return rows.map(({ id, at, reason, firstId, firstTitle, secondId, secondTitle }) => ({
    id,
    at,
    reason,
    items: [
      { id: firstId, title: firstTitle },
      { id: secondId, title: secondTitle },
    ] as const,
  }));
}

export async function readDisagreements(db: Database, topicId: number) {
  const rows = await disagreementPage(db, topicId, { cursor: null, limit: DISAGREEMENTS_SHOWN });

  return rows.map(({ id, reason, items: pair }) => ({ id, reason, items: pair }));
}
