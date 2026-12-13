import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { answeringRefusal, insertGuard } from "../../../core/kernel/guards.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { highlights, items, threadComments } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import type { Tally } from "./x-check-state.ts";

export type Withdrawn = "withdrawn" | "held" | "superseded";

export interface Ledger {
  readonly owns: SQL;
  readonly tallied: (tally: Readonly<Tally>) => BatchItem<"sqlite">;
}

export interface Revision {
  readonly itemId: number;
  readonly generation: number;
}

export function revisionHolds({ itemId, generation }: Readonly<Revision>): SQL {
  return sql`exists (select 1 from ${items} where ${items.id} = ${itemId} and ${items.generation} = ${generation})`;
}

export function plannedBatch<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  ledger: Readonly<Ledger>,
  current: SQL,
  writes: Writes,
) {
  return answeringRefusal(
    "outcome",
    async () => {
      const held = await whileOpen(() =>
        heldBatch(db, [insertGuard(db, current, "outcome"), ...writes] as const, ledger.owns),
      );

      if (held === null || isClosed(held)) return "held" as const;

      const [, ...results] = held;

      return results;
    },
    "superseded" as const,
  );
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

export async function droppedReplies(
  db: Database,
  ledger: Readonly<Ledger>,
  revision: Readonly<Revision>,
  replyIds: ReadonlyArray<string>,
): Promise<Withdrawn> {
  const { itemId } = revision;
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
  const stored = and(
    eq(threadComments.itemId, itemId),
    eq(threadComments.source, "x"),
    eq(threadComments.kind, "comment"),
    sql`${threadComments.id} in ${listedIds(replyIds)}`,
  );
  const writes = [
    ledger.tallied({ removed: replyIds.length }),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
    db
      .delete(highlights)
      .where(
        and(eq(highlights.itemId, itemId), sql`${highlights.commentId} in ${listedIds(replyIds)}`),
      ),
    db.delete(threadComments).where(stored),
    ...commentPartWrites(
      db,
      eq(items.id, itemId),
      remaining.flatMap(({ body }) => (body === null ? [] : [body])),
    ),
  ] as const;
  const current = sql`${revisionHolds(revision)} and (select count(*) from ${threadComments} where ${stored}) = ${replyIds.length}`;
  const written = await plannedBatch(db, ledger, current, writes);

  return written === "held" || written === "superseded" ? written : "withdrawn";
}
