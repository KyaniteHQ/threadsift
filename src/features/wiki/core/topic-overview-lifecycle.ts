import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SubqueryWithSelection } from "drizzle-orm/sqlite-core";

import type { OverviewFailure } from "../../../core/contract/topic-overview-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { topicPages } from "../../../core/schema/schema.ts";

type Topic = number | Readonly<SQLWrapper>;

function pageOf(topicId: Topic, when: Readonly<SQLWrapper>) {
  return and(eq(topicPages.topicId, topicId), sql`${when}`);
}

export function overviewOpened(db: Database, topicId: Topic, when: Readonly<SQLWrapper> = sql`1`) {
  return db
    .update(topicPages)
    .set({ failure: evenIfOvertaken(null) })
    .where(pageOf(topicId, when));
}

export function overviewStored(
  db: Database,
  page: Readonly<
    Pick<typeof topicPages.$inferSelect, "topicId" | "overview" | "revision" | "builtFrom">
  >,
) {
  const stored = { ...page, failure: null, updatedAt: Date.now() };

  return db
    .insert(topicPages)
    .values(stored)
    .onConflictDoUpdate({ target: topicPages.topicId, set: stored });
}

export function overviewOutdated(db: Database, topicId: Topic, when: Readonly<SQLWrapper>) {
  return db
    .update(topicPages)
    .set({ overview: null, revision: sql`${topicPages.revision} + 1` })
    .where(and(pageOf(topicId, when), isNotNull(topicPages.overview)));
}

export function overviewRemoved(db: Database, topicId: Topic, when: Readonly<SQLWrapper>) {
  return db.delete(topicPages).where(pageOf(topicId, when));
}

type TopicIds = SubqueryWithSelection<{ topicId: SQL.Aliased<number> }, "failing">;

export function overviewsFailed(db: Database, topicIds: TopicIds, failure: OverviewFailure) {
  return db
    .insert(topicPages)
    .select(
      db
        .select({
          topicId: topicIds.topicId,
          overview: sql<null>`null`.as("overview"),
          revision: sql<number>`0`.as("revision"),
          builtFrom: sql<string>`'[]'`.as("built_from"),
          failure: sql<OverviewFailure>`${failure}`.as("failure"),
          updatedAt: sql<number>`${Date.now()}`.as("updated_at"),
        })
        .from(topicIds)
        .where(sql`1`),
    )
    .onConflictDoUpdate({ target: topicPages.topicId, set: { failure: evenIfOvertaken(failure) } });
}
