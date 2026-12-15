import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { runStillRunning } from "./x-check-state.ts";
import type { Fence } from "./x-check-state.ts";

export type Stopped = "held" | "superseded";

export type Withdrawn = "withdrawn" | "skipped" | Stopped;

export function isStopped(step: Withdrawn): step is Stopped {
  return step === "held" || step === "superseded";
}

export interface Unit {
  readonly fence: Readonly<Fence> | null;
  readonly stored?: SQL;
  readonly counted: ReadonlyArray<BatchItem<"sqlite">>;
}

export async function batchedUnlessStopped<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  { fence, stored }: Readonly<Pick<Unit, "fence" | "stored">>,
) {
  const running = fence === null ? undefined : runStillRunning(db, fence);
  const results = await whileOpen(() => heldBatch(db, writes, and(running, stored)));

  if (isClosed(results)) return "held";

  if (results !== null) return results;

  return running === undefined || (await guardHolds(db, running)) ? "skipped" : "superseded";
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

export function droppedRows(itemId: number, replyIds: ReadonlyArray<string>) {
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
  unit: Readonly<Unit>,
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
  const writes = [
    ...STALE.itemChanged(db, eq(items.id, itemId)),
    db
      .delete(highlights)
      .where(
        and(eq(highlights.itemId, itemId), sql`${highlights.commentId} in ${listedIds(replyIds)}`),
      ),
    ...unit.counted,
    db.delete(threadComments).where(droppedRows(itemId, replyIds)),
    ...commentPartWrites(
      db,
      eq(items.id, itemId),
      remaining.flatMap(({ body }) => (body === null ? [] : [body])),
    ),
  ] as const;
  const written = await batchedUnlessStopped(db, writes, unit);

  return Array.isArray(written) ? "withdrawn" : written;
}
