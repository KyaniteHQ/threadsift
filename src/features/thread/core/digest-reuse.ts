import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { digestGeneration, digestStillOwed } from "../../../core/kernel/digest-stored.ts";
import { hasOpenJob } from "../../../core/kernel/job-rows.ts";
import { digests, items, threadComments, threads } from "../../../core/kernel/schema.ts";
import type { Owner } from "./thread-store.ts";

export function digestReusedWrites(
  db: Database,
  owner: Readonly<Owner>,
  comparedAt: number,
  { followsCompared = false }: Readonly<{ followsCompared?: boolean }> = {},
): ReadonlyArray<BatchItem<"sqlite">> {
  const next = followsCompared ? sql`${items.generation} = ${comparedAt + 1}` : sql`1`;
  const reused = sql`exists (select 1 from ${items} where ${items.id} = ${owner.id} and not ${digestStillOwed()} and ${next} and not exists ${hasOpenJob("digest")} and ${digestGeneration(items.id)} = ${comparedAt} and ${comparedAt} < ${items.generation})`;
  const published = sql`${digestGeneration(owner.id)} = (${owner.generation})`;
  const kept = sql`coalesce((select earlier.kept from ${threadComments} as earlier where earlier.item_id = ${threadComments.itemId} and earlier.id = ${threadComments.id} and earlier.generation = ${digestGeneration(threadComments.itemId)}), 0)`;

  return [
    db
      .update(threadComments)
      .set({ kept: sql<boolean>`${kept}` })
      .where(
        and(
          eq(threadComments.itemId, owner.id),
          sql`${threadComments.generation} = (${owner.generation})`,
          reused,
        ),
      ),
    db
      .update(digests)
      .set({ generation: sql<number>`(${owner.generation})` })
      .where(and(eq(digests.itemId, owner.id), reused)),
    db
      .delete(threadComments)
      .where(
        and(
          eq(threadComments.itemId, owner.id),
          sql`${threadComments.generation} <> (${owner.generation})`,
          published,
        ),
      ),
    db
      .delete(threads)
      .where(
        and(
          eq(threads.itemId, owner.id),
          sql`${threads.generation} <> (${owner.generation})`,
          published,
        ),
      ),
  ];
}
