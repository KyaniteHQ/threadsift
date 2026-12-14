import { and, eq, exists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { among, repliesAmong } from "./x-check-locate.ts";

export type Withdrawal =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "skipped" }
  | { readonly kind: "deferred" }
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

function keptOf(itemId: number) {
  return and(eq(threadComments.itemId, itemId), eq(threadComments.kept, true));
}

const ROW_KEY = sql<string>`${threadComments.generation} || ':' || ${threadComments.position}`;

function stillKept(db: Database, itemId: number, keys: ReadonlyArray<string>): SQL {
  const read = sql`(select value from json_each(${JSON.stringify(keys)}))`;
  const added = db
    .select({ one: sql`1` })
    .from(threadComments)
    .where(and(keptOf(itemId), sql`${ROW_KEY} not in ${read}`));
  const count = db
    .select({ n: sql`count(*)` })
    .from(threadComments)
    .where(keptOf(itemId));

  return sql`(not ${exists(added)} and (${count}) = ${keys.length})`;
}

export async function droppedReplies(
  db: Database,
  itemId: number,
  { gone, stillStored }: Readonly<{ gone: ReadonlyArray<string>; stillStored: SQL }>,
): Promise<Withdrawal> {
  const kept = await db
    .select({ key: ROW_KEY, body: threadComments.body })
    .from(threadComments)
    .where(keptOf(itemId))
    .orderBy(threadComments.position);
  const listed = and(eq(threadComments.itemId, itemId), repliesAmong(gone));
  const written = await batchedUnlessHeld(
    db,
    [
      db.delete(threadComments).where(listed).returning({ id: threadComments.id }),
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      db
        .delete(highlights)
        .where(and(eq(highlights.itemId, itemId), among(highlights.commentId, gone))),
      ...commentPartWrites(
        db,
        eq(items.id, itemId),
        kept.flatMap(({ body }) => (body === null ? [] : [body])),
      ),
    ] as const,
    sql`(${stillStored} and ${stillKept(
      db,
      itemId,
      kept.map(({ key }) => key),
    )})`,
  );

  if (written === "held" || written === "skipped") return { kind: written };

  const [deleted] = written;

  return { kind: "applied", removed: deleted.length, refreshed: 0 };
}
