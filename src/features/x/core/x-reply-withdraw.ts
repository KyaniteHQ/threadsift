import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";

export type Withdrawn = "withdrawn" | "held";

export async function batchedUnlessHeld<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  lease: Readonly<CheckLease>,
) {
  const results = await whileOpen(() => heldBatch(db, writes, holdsCheckLease(lease)));

  return results === null || isClosed(results) ? "held" : results;
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

export async function droppedReplies(
  db: Database,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  lease: Readonly<CheckLease>,
): Promise<Withdrawn> {
  const remaining = await db
    .select({ body: threadComments.body })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, itemId),
        eq(threadComments.kept, true),
        sql`${threadComments.id} not in ${listedIds(replyIds)}`,
      ),
    )
    .orderBy(threadComments.position);
  const written = await batchedUnlessHeld(
    db,
    [
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      db
        .delete(highlights)
        .where(
          and(
            eq(highlights.itemId, itemId),
            sql`${highlights.commentId} in ${listedIds(replyIds)}`,
          ),
        ),
      db
        .delete(threadComments)
        .where(
          and(
            eq(threadComments.itemId, itemId),
            eq(threadComments.source, "x"),
            eq(threadComments.kind, "comment"),
            sql`${threadComments.id} in ${listedIds(replyIds)}`,
          ),
        ),
      ...commentPartWrites(
        db,
        eq(items.id, itemId),
        remaining.flatMap(({ body }) => (body === null ? [] : [body])),
      ),
    ] as const,
    lease,
  );

  return written === "held" ? "held" : "withdrawn";
}
