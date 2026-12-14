import { and, eq, exists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { repliesNamed } from "./x-check-locate.ts";

export type Withdrawal =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "skipped" }
  | { readonly kind: "held" };

export async function batchedUnlessHeld<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  condition?: SQL,
) {
  const results = await whileOpen(() => heldBatch(db, writes, condition));

  if (isClosed(results)) return "held";

  return results ?? "skipped";
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

function keptBodies(db: Database, itemId: number, droppedIds: ReadonlyArray<string>) {
  return db
    .select({ body: threadComments.body })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, itemId),
        eq(threadComments.kept, true),
        sql`${threadComments.id} not in ${listedIds(droppedIds)}`,
      ),
    )
    .orderBy(threadComments.position);
}

export async function droppedReplies(
  db: Database,
  itemId: number,
  replyIds: ReadonlyArray<string>,
): Promise<Withdrawal> {
  const remaining = await keptBodies(db, itemId, replyIds);
  const listed = and(eq(threadComments.itemId, itemId), repliesNamed(JSON.stringify(replyIds)));
  const written = await batchedUnlessHeld(
    db,
    [
      db.delete(threadComments).where(listed).returning({ id: threadComments.id }),
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      db
        .delete(highlights)
        .where(
          and(
            eq(highlights.itemId, itemId),
            sql`${highlights.commentId} in ${listedIds(replyIds)}`,
          ),
        ),
      ...commentPartWrites(
        db,
        eq(items.id, itemId),
        remaining.flatMap(({ body }) => (body === null ? [] : [body])),
      ),
    ] as const,
    exists(
      db
        .select({ one: sql`1` })
        .from(threadComments)
        .where(listed),
    ),
  );

  if (written === "held" || written === "skipped") return { kind: written };

  const [deleted] = written;

  return { kind: "applied", removed: deleted.length, refreshed: 0 };
}
