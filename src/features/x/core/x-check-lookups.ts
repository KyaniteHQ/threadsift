import { and, desc, eq, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import { xCheckLookups } from "../../../core/kernel/schema.ts";
import { ROOT_IDS, STORED_IDS, laterThan } from "./x-check-ids.ts";
import { LOOKUP_IDS } from "./x-check-lookup.ts";
import { owns, tallied } from "./x-check-state.ts";
import type { Fence } from "./x-check-state.ts";

export interface Seed {
  readonly replace: boolean;
  readonly after: string | null;
}

export interface Lookups {
  readonly absent: ReadonlyArray<string>;
  readonly pending: ReadonlyArray<string>;
}

function listedIds(ids: ReadonlyArray<string>) {
  return sql`(select value from json_each(${JSON.stringify(ids)}))`;
}

export function seededLookups(
  db: Database,
  fence: Readonly<Fence>,
  { replace, after }: Readonly<Seed>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const owned = owns(fence);
  const listed = db.insert(xCheckLookups).select(
    db
      .select({
        postId: sql<string>`id`.as("post_id"),
        root: sql<boolean>`id in (${ROOT_IDS})`.as("root"),
        state: sql<"pending">`'pending'`.as("state"),
      })
      .from(sql`(${STORED_IDS}) as stored`)
      .where(
        and(
          owned,
          replace ? undefined : notExists(db.select({ one: sql`1` }).from(xCheckLookups)),
          after === null ? undefined : laterThan(after),
        ),
      ),
  );

  return replace ? [db.delete(xCheckLookups).where(owned), listed] : [listed];
}

export async function seededRun(
  db: Database,
  fence: Readonly<Fence>,
  seed: Readonly<Seed>,
): Promise<void> {
  await db.batch([tallied(db, fence, { cursor: null }), ...seededLookups(db, fence, seed)]);
}

export async function nextLookups(db: Database): Promise<Lookups> {
  const rows = await db
    .select({ postId: xCheckLookups.postId, state: xCheckLookups.state })
    .from(xCheckLookups)
    .where(sql`${xCheckLookups.state} <> 'done'`)
    .orderBy(
      desc(sql`${xCheckLookups.state} = 'absent'`),
      desc(xCheckLookups.root),
      sql`length(${xCheckLookups.postId})`,
      xCheckLookups.postId,
    )
    .limit(LOOKUP_IDS);
  const idsIn = (state: string) => rows.flatMap((row) => (row.state === state ? [row.postId] : []));

  return { absent: idsIn("absent"), pending: idsIn("pending") };
}

export function answeredLookups(
  db: Database,
  fence: Readonly<Fence>,
  chunk: ReadonlyArray<string>,
  absent: ReadonlyArray<string>,
): Promise<boolean> {
  return guardedBatch(db, owns(fence), [
    db
      .update(xCheckLookups)
      .set({
        state: sql`case when ${xCheckLookups.postId} in ${listedIds(absent)} then 'absent' else 'done' end`,
      })
      .where(
        and(
          eq(xCheckLookups.state, "pending"),
          sql`${xCheckLookups.postId} in ${listedIds(chunk)}`,
        ),
      ),
    tallied(db, fence, { looked: chunk.length }),
  ]);
}

export function appliedLookups(db: Database, fence: Readonly<Fence>): Promise<boolean> {
  return guardedBatch(db, owns(fence), [
    db.update(xCheckLookups).set({ state: "done" }).where(eq(xCheckLookups.state, "absent")),
  ]);
}
