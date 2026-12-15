import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import { countedRun } from "./x-check-state.ts";
import type { Counted, Holding } from "./x-check-state.ts";

export type Withdrawn = "withdrawn" | "held";

export async function batchedUnlessHeld<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  { fence, lease }: Readonly<Holding>,
  counted: Readonly<Counted>,
) {
  const results = await whileOpen(() =>
    heldBatch(db, [countedRun(db, fence, counted), ...writes] as const, holdsCheckLease(lease)),
  );

  if (results === null || isClosed(results)) return "held";

  const [, ...written] = results;

  return written;
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

function droppedRows(itemId: number, replyIds: ReadonlyArray<string>) {
  return and(
    eq(threadComments.itemId, itemId),
    eq(threadComments.source, "x"),
    eq(threadComments.kind, "comment"),
    sql`${threadComments.id} in ${listedIds(replyIds)}`,
  );
}

export async function droppedReplies(
  db: Database,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  holding: Readonly<Holding>,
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
      db.delete(threadComments).where(droppedRows(itemId, replyIds)),
      ...commentPartWrites(
        db,
        eq(items.id, itemId),
        remaining.flatMap(({ body }) => (body === null ? [] : [body])),
      ),
    ] as const,
    holding,
    { removed: db.$count(threadComments, droppedRows(itemId, replyIds)), refreshed: 0 },
  );

  return written === "held" ? "held" : "withdrawn";
}
