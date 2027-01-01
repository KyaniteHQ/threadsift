import { sql } from "drizzle-orm";

import { listText } from "../kernel/sql-expressions.ts";
import { highlights } from "../schema/schema.ts";

export function highlightedComments(itemId: number) {
  return sql<string>`(select json_group_array(marked.id) from (select distinct ${highlights.commentId} as id from ${highlights} where ${highlights.itemId} = ${itemId} and ${highlights.commentId} is not null order by 1) as marked)`;
}

export function highlightsAre(itemId: number, commentIds: ReadonlyArray<string>) {
  return sql`${highlightedComments(itemId)} is ${listText(commentIds)}`;
}
