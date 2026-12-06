import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";

export const X_ROOT_PREFIX = "https://x.com/i/status/";

const STORED_IDS = sql`select substr(${items.normalizedUrl}, ${X_ROOT_PREFIX.length + 1}) as id from ${items} where ${items.source} = 'x' and (${items.postText} is not null or ${items.postTextKey} is not null)
  union select ${threadComments.id} as id from ${threadComments} where ${threadComments.source} = 'x' and ${threadComments.kind} = 'comment'
  union select json_extract(quote.value, '$.id') as id from ${threads}, json_each(${threads.xAttribution}) as author, json_each(author.value, '$.quotes') as quote where ${threads.xAttribution} is not null`;

export async function storedPostIds(db: Database): Promise<readonly string[]> {
  const rows = await db
    .select({ id: sql<string>`id` })
    .from(sql`(${STORED_IDS}) as stored`)
    .orderBy(sql`length(id)`, sql`id`);

  return rows.map(({ id }) => id);
}

export async function storedPostCount(db: Database): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(sql`(${STORED_IDS}) as stored`);

  return row?.count ?? 0;
}
