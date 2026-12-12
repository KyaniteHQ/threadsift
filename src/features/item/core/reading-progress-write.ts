import { and, eq, or, sql } from "drizzle-orm";

import { READING_PROGRESS_MAX } from "../../../core/contract/reading-progress.ts";
import type { ReadingProgressRequest } from "../../../core/contract/reading-progress.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { databaseIdentity, items } from "../../../core/kernel/schema.ts";
import { STORES_CONTENT } from "../../../core/kernel/stores-content.ts";
import { itemRead } from "./item-selection.ts";
import type { ListedItemRow } from "./item-selection.ts";

export type ReadingProgressWrite =
  | { readonly kind: "saved"; readonly item: ListedItemRow }
  | { readonly kind: "no-item" }
  | { readonly kind: "stale" }
  | Closed;

function measuredHere({ database, revision }: Readonly<ReadingProgressRequest>) {
  return sql`${items.generation} = ${revision} and exists (select 1 from ${databaseIdentity} where ${databaseIdentity.value} = ${database})`;
}

export async function setReadingProgress(
  db: Database,
  id: number,
  request: Readonly<ReadingProgressRequest>,
): Promise<ReadingProgressWrite> {
  const { percent } = request;
  const completes = percent === READING_PROGRESS_MAX || request.readToEnd === true;
  const itemId = eq(items.id, id);
  const holds = and(measuredHere(request), percent === null ? sql`1` : STORES_CONTENT);
  const written = await whileOpen(() =>
    heldBatch(db, [
      db
        .update(items)
        .set({
          readingProgress: percent,
          readToEnd: sql`${items.readToEnd} or coalesce(${items.readingProgress} = ${READING_PROGRESS_MAX}, 0) or ${Number(completes)}`,
        })
        .where(
          and(
            itemId,
            holds,
            or(
              sql`${items.readingProgress} is not ${percent}`,
              completes ? eq(items.readToEnd, false) : undefined,
            ),
          ),
        ),
      itemRead(db, itemId),
      db
        .select({ holds: sql<number>`${holds}`.as("holds") })
        .from(items)
        .where(itemId),
    ] as const),
  );

  if (isClosed(written)) return written;

  const [, [item] = [], [verdict] = []] = written ?? [];

  if (item === undefined) return { kind: "no-item" };

  return verdict?.holds === 1 ? { kind: "saved", item } : { kind: "stale" };
}
