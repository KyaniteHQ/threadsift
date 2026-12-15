import { and, eq, sql } from "drizzle-orm";

import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { openJobsOfKinds } from "../../../core/kernel/job-rows.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { X_ROOT_PREFIX } from "./x-check-ids.ts";

export interface Reply {
  readonly itemId: number;
  readonly id: string;
  readonly kept: boolean;
}

function chunksOf(values: ReadonlyArray<string | number>): ReadonlyArray<string> {
  return jsonArrays(values.map((value) => JSON.stringify(value)));
}

function listed(json: string) {
  return sql`(select value from json_each(${json}))`;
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

export function unrefreshed(downloadedAt: number | null) {
  if (downloadedAt === null) return sql`1`;

  return sql`(${items.fetchedAt} is null or ${items.fetchedAt} <= ${downloadedAt}) and not exists ${openJobsOfKinds(INTAKE_JOB_KINDS)}`;
}

export async function unrefreshedItemsOf(
  db: Database,
  itemIds: ReadonlyArray<number>,
  downloadedAt: number | null,
): Promise<ReadonlyArray<number>> {
  const found = await Promise.all(
    chunksOf(itemIds).map((json) =>
      db
        .select({ itemId: items.id })
        .from(items)
        .where(and(amongJson(items.id, json), unrefreshed(downloadedAt))),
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
