import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openingJob } from "../../../core/kernel/job-rows.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";
import type { CheckResult } from "./x-check-wire.ts";
import { type WithdrawPorts, withdrawnPost } from "./x-check-withdraw.ts";

export interface Applied {
  readonly removed: number;
  readonly refreshed: number;
}

interface Located {
  readonly itemId: number;
  readonly originalUrl: string;
  readonly normalizedUrl: string;
}

function idsOf(results: readonly Readonly<CheckResult>[], action: string): readonly string[] {
  return [...new Set(results.flatMap((result) => (result.action === action ? [result.id] : [])))];
}

function chunksOf(values: readonly string[]): readonly string[] {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
}

async function rootsOf(db: Database, ids: readonly string[]): Promise<readonly Located[]> {
  const found = await Promise.all(
    chunksOf(ids.map((id) => `${X_ROOT_PREFIX}${id}`)).map((json) =>
      db
        .select({
          itemId: items.id,
          originalUrl: items.originalUrl,
          normalizedUrl: items.normalizedUrl,
        })
        .from(items)
        .where(and(eq(items.source, "x"), sql`${items.normalizedUrl} in ${listed(json)}`)),
    ),
  );

  return found.flat();
}

async function repliesOf(db: Database, ids: readonly string[]) {
  const found = await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .select({ itemId: threadComments.itemId, kept: threadComments.kept })
        .from(threadComments)
        .where(
          and(
            eq(threadComments.source, "x"),
            eq(threadComments.kind, "comment"),
            sql`${threadComments.id} in ${listed(json)}`,
          ),
        ),
    ),
  );

  return found.flat();
}

async function quotingItemsOf(db: Database, ids: readonly string[]): Promise<readonly number[]> {
  const found = await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .selectDistinct({ itemId: threads.itemId })
        .from(threads)
        .innerJoin(sql`json_each(${threads.xAttribution}) as author`, sql`1`)
        .innerJoin(sql`json_each(author.value, '$.quotes') as quote`, sql`1`)
        .where(sql`json_extract(quote.value, '$.id') in ${listed(json)}`),
    ),
  );

  return found.flat().map(({ itemId }) => itemId);
}

async function droppedReplies(db: Database, ids: readonly string[]): Promise<number> {
  const rows = await repliesOf(db, ids);
  const keptIn = [...new Set(rows.filter(({ kept }) => kept).map(({ itemId }) => itemId))];

  await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .delete(threadComments)
        .where(
          and(
            eq(threadComments.source, "x"),
            eq(threadComments.kind, "comment"),
            sql`${threadComments.id} in ${listed(json)}`,
          ),
        ),
    ),
  );

  for (const itemId of keptIn) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each Item's search parts are rebuilt from the Kept comments that are left, one Item at a time.
    const bodies = await db
      .select({ body: threadComments.body })
      .from(threadComments)
      .where(and(eq(threadComments.itemId, itemId), eq(threadComments.kept, true)))
      .orderBy(threadComments.position);

    // oxlint-disable-next-line eslint/no-await-in-loop -- Each Item's search parts are rebuilt from the Kept comments that are left, one Item at a time.
    await db.batch([
      ...STALE.itemChanged(db, eq(items.id, itemId)),
      ...commentPartWrites(
        db,
        eq(items.id, itemId),
        bodies.flatMap(({ body }) => (body === null ? [] : [body])),
      ),
    ] as const);
  }

  return rows.length;
}

async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: readonly number[],
): Promise<number> {
  const { db } = ports;
  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);

  for (const row of rows) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- A refresh opens one fetch job for each Item and queues it.
    const [, opened] = await db.batch([
      reopenedFetch(db, eq(items.id, row.itemId), null),
      openingJob(db, {
        kind: "fetch",
        address: row.originalUrl,
        normalizedUrl: row.normalizedUrl,
        now: Date.now(),
      }),
    ] as const);

    // oxlint-disable-next-line eslint/no-await-in-loop -- A refresh opens one fetch job for each Item and queues it.
    await enqueueRows(ports, opened);
  }

  return rows.length;
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: readonly Readonly<CheckResult>[],
): Promise<Applied> {
  const { db } = ports;
  const deleted = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const gone = new Set((await rootsOf(db, deleted)).map(({ itemId }) => itemId));

  for (const itemId of gone) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each Item is withdrawn in its own batch, in order.
    await withdrawnPost(ports, itemId);
  }

  const changed = new Set([
    ...(await rootsOf(db, edited)).map(({ itemId }) => itemId),
    ...(await repliesOf(db, edited)).map(({ itemId }) => itemId),
    ...(await quotingItemsOf(db, [...deleted, ...edited])),
  ]);
  const dropped = await droppedReplies(db, deleted);
  const refreshed = await refreshedItems(
    ports,
    [...changed].filter((itemId) => !gone.has(itemId)),
  );

  return { removed: gone.size + dropped, refreshed };
}
