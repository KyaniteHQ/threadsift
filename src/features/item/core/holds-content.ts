import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { githubRepos, items, threads } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { ownerOf } from "./thread-store.ts";

export const HOLDS_CONTENT = sql`(${items.postText} is not null or ${items.postTextKey} is not null or exists (select 1 from ${threads} where ${threads.itemId} = ${items.id}) or exists (select 1 from ${githubRepos} where ${githubRepos.itemId} = ${items.id}))`;

export function holdsNoContent(normalizedUrl: string): SQL {
  const { id } = ownerOf(normalizedUrl);

  return sql`not exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl} and ${HOLDS_CONTENT})
    and not ${holdsCapturedPage(id)}`;
}
