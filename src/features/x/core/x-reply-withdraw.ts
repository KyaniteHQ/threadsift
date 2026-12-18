import { and, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import { countedRun } from "./x-check-state.ts";
import type { Counted, Holding } from "./x-check-state.ts";

export type Withdrawn = "withdrawn" | "held";

export function awaitsWithdrawal(): SQL {
  return sql`(${items.xNote} is not 'x-post-absent' or ${HOLDS_CONTENT})`;
}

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

function droppedRows(itemId: number, replyIds: ReadonlyArray<string>) {
  return and(
    eq(threadComments.itemId, itemId),
    eq(threadComments.source, "x"),
    eq(threadComments.kind, "comment"),
    among(threadComments.id, replyIds),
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
        not(among(threadComments.id, replyIds)),
      ),
    )
    .orderBy(threadComments.position);
  const written = await batchedUnlessHeld(
    db,
    [
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      db
        .delete(highlights)
        .where(and(eq(highlights.itemId, itemId), among(highlights.commentId, replyIds))),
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
