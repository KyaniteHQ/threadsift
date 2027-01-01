import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { xNormalizedUrl } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  digestXPosts,
  items,
  suppliedDigests,
  threadComments,
  xPosts,
} from "../../../core/schema/schema.ts";
import { markedXReplies } from "../../item/core/withdrawal-read.ts";
import type { CheckRow } from "./x-check-state.ts";

function storedIds(db: Database, union: SQL): SQL {
  return sql`select ${xPosts.id} as id from ${xPosts}
  ${union} select ${digestXPosts.id} as id from ${digestXPosts}
  ${union} select ${threadComments.id} as id from ${threadComments} where ${threadComments.source} = 'x' and ${threadComments.kind} = 'comment'
  ${union} select substr(${items.normalizedUrl}, ${xNormalizedUrl("").length + 1}) as id from ${suppliedDigests} join ${items} on ${items.id} = ${suppliedDigests.itemId} where ${items.source} = 'x'
  ${union} select marked.id as id from ${markedXReplies(db)} as marked`;
}

const X_EPOCH_MS = 1_288_834_974_657n;

const TIME_SHIFT = 22n;

export type IdScope = Readonly<Pick<CheckRow, "slice" | "bound">>;

export const EVERY_ID: IdScope = { slice: "all", bound: null };

export function snowflakeBefore(ms: number): string {
  return ((BigInt(ms) - X_EPOCH_MS) << TIME_SHIFT).toString();
}

export function afterCursor(
  ids: ReadonlyArray<string>,
  cursor: string | null,
): ReadonlyArray<string> {
  if (cursor === null) return ids;

  return ids.filter(
    (id) => id.length > cursor.length || (id.length === cursor.length && id > cursor),
  );
}

function belowBound(bound: string): SQL {
  return sql`(length(id) < ${bound.length} or (length(id) = ${bound.length} and id < ${bound}))`;
}

function inScope({ slice, bound }: Readonly<IdScope>): SQL | undefined {
  if (bound === null || slice === "all") return undefined;

  return slice === "old" ? belowBound(bound) : sql`not ${belowBound(bound)}`;
}

export function storedIdRead(db: Database, scope: Readonly<IdScope> = EVERY_ID) {
  return db
    .select({ id: sql<string>`id` })
    .from(sql`(${storedIds(db, sql`union`)}) as stored`)
    .where(inScope(scope))
    .orderBy(sql`length(id)`, sql`id`);
}

export async function storedPostIds(
  db: Database,
  scope: Readonly<IdScope> = EVERY_ID,
): Promise<ReadonlyArray<string>> {
  const rows = await storedIdRead(db, scope);

  return rows.map(({ id }) => id);
}

export async function storedPostCount(db: Database): Promise<number> {
  const candidates = storedIds(db, sql`union all`);
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(sql`(select id from (${candidates}) as candidates group by id) as stored`);

  return row?.count ?? 0;
}
