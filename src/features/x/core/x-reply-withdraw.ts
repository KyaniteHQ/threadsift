import { and, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { keptCommentPartWrites } from "../../item/core/search-kept-comments.ts";
import { among, onlyRepliesStored, repliesAmong } from "./x-check-locate.ts";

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

export async function droppedReplies(
  db: Database,
  itemId: number,
  gone: ReadonlyArray<string>,
): Promise<Withdrawal> {
  const listed = and(eq(threadComments.itemId, itemId), repliesAmong(gone));
  const written = await batchedUnlessHeld(
    db,
    [
      db.delete(threadComments).where(listed).returning({ id: threadComments.id }),
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      db
        .delete(highlights)
        .where(and(eq(highlights.itemId, itemId), among(highlights.commentId, gone))),
      ...keptCommentPartWrites(db, itemId),
    ] as const,
    onlyRepliesStored(db, itemId, gone),
  );

  if (written === "held" || written === "skipped") return { kind: written };

  const [deleted] = written;

  return { kind: "applied", removed: deleted.length, refreshed: 0 };
}
