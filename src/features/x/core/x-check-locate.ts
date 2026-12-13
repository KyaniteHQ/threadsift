import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";

export interface Reply {
  readonly itemId: number;
  readonly id: string;
  readonly kept: boolean;
}

function chunksOf(values: ReadonlyArray<string>): ReadonlyArray<string> {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
}

export function lookupQueries(ids: ReadonlyArray<string>): number {
  if (ids.length === 0) return 0;

  return chunksOf(ids.map((id) => `${X_ROOT_PREFIX}${id}`)).length + 3 * chunksOf(ids).length;
}

export async function rootItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(ids.map((id) => `${X_ROOT_PREFIX}${id}`)).map((json) =>
      db
        .select({ itemId: items.id })
        .from(items)
        .where(
          and(
            eq(items.source, "x"),
            sql`${items.xNote} is not 'x-post-absent'`,
            sql`${items.normalizedUrl} in ${listed(json)}`,
          ),
        ),
    ),
  );

  return found.flat().map(({ itemId }) => itemId);
}

export async function repliesOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<Reply>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .select({ itemId: threadComments.itemId, id: threadComments.id, kept: threadComments.kept })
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

export async function quotingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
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

export async function followingItemsOf(
  db: Database,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(ids).map((json) =>
      db
        .selectDistinct({ itemId: threads.itemId })
        .from(threads)
        .innerJoin(sql`json_each(${threads.followUpIds}) as follow`, sql`1`)
        .where(sql`follow.value in ${listed(json)}`),
    ),
  );

  return found.flat().map(({ itemId }) => itemId);
}
