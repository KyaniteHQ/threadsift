import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { XCheckSlice } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";

export const X_ROOT_PREFIX = "https://x.com/i/status/";

export const ROOT_IDS = sql`select substr(${items.normalizedUrl}, ${X_ROOT_PREFIX.length + 1}) as id from ${items} where ${items.source} = 'x' and (${items.postText} is not null or ${items.postTextKey} is not null)`;

const PASSAGE_IDS = sql`select ${threadComments.id} as id from ${threadComments} where ${threadComments.source} = 'x' and ${threadComments.kind} = 'comment'
  union select json_extract(quote.value, '$.id') as id from ${threads}, json_each(${threads.xAttribution}) as author, json_each(author.value, '$.quotes') as quote where ${threads.xAttribution} is not null
  union select follow.value as id from ${threads}, json_each(${threads.followUpIds}) as follow where ${threads.followUpIds} is not null`;

export const STORED_IDS = sql`${ROOT_IDS} union ${PASSAGE_IDS}`;

const X_EPOCH_MS = 1_288_834_974_657n;

const TIME_SHIFT = 22n;

export interface IdScope {
  readonly slice: XCheckSlice;
  readonly bound: string | null;
}

export const EVERY_ID: IdScope = { slice: "all", bound: null };

export function snowflakeBefore(ms: number): string {
  return ((BigInt(ms) - X_EPOCH_MS) << TIME_SHIFT).toString();
}

function belowBound(bound: string): SQL {
  return sql`(length(id) < ${bound.length} or (length(id) = ${bound.length} and id < ${bound}))`;
}

function inScope({ slice, bound }: Readonly<IdScope>): SQL | undefined {
  if (bound === null || slice === "all") return undefined;

  return slice === "old" ? belowBound(bound) : sql`not ${belowBound(bound)}`;
}

export function laterThan(id: string): SQL {
  return sql`(length(id) > ${id.length} or (length(id) = ${id.length} and id > ${id}))`;
}

export async function storedPostIds(
  db: Database,
  scope: Readonly<IdScope> = EVERY_ID,
): Promise<ReadonlyArray<string>> {
  const rows = await db
    .select({ id: sql<string>`id` })
    .from(sql`(${STORED_IDS}) as stored`)
    .where(inScope(scope))
    .orderBy(sql`length(id)`, sql`id`);

  return rows.map(({ id }) => id);
}

export async function storedPostCount(db: Database): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(sql`(${STORED_IDS}) as stored`);

  return row?.count ?? 0;
}
