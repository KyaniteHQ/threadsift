import { and, eq, sql } from "drizzle-orm";

import type { ReadingProgressRequest } from "../../../core/contract/reading-progress.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { databaseIdentity, githubRepos, items, threads } from "../../../core/kernel/schema.ts";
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

const STORES_CONTENT = sql`(${items.postText} is not null or ${items.postTextKey} is not null or exists (select 1 from ${threads} where ${threads.itemId} = ${items.id}) or exists (select 1 from ${githubRepos} where ${githubRepos.itemId} = ${items.id}))`;

export async function setReadingProgress(
  db: Database,
  id: number,
  request: Readonly<ReadingProgressRequest>,
): Promise<ReadingProgressWrite> {
  const { percent } = request;
  const itemId = eq(items.id, id);
  const holds = and(measuredHere(request), percent === null ? sql`1` : STORES_CONTENT);
  const written = await whileOpen(() =>
    heldBatch(db, [
      db
        .update(items)
        .set({ readingProgress: percent })
        .where(and(itemId, holds, sql`${items.readingProgress} is not ${percent}`)),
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
