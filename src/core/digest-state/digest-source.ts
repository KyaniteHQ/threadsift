import { isNotNull, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { items, threadComments } from "../schema/schema.ts";

function eligibleComments(): SQL {
  return sql`exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = ${items.generation} and ${threadComments.eligible} = 1)`;
}

export function hasDigestSource() {
  return or(isNotNull(items.postText), isNotNull(items.postTextKey), eligibleComments()) ?? sql`0`;
}
