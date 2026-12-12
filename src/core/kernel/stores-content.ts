import { sql } from "drizzle-orm";

import { githubRepos, items, threads } from "./schema.ts";

export const STORES_CONTENT = sql`(${items.postText} is not null or ${items.postTextKey} is not null or exists (select 1 from ${threads} where ${threads.itemId} = ${items.id}) or exists (select 1 from ${githubRepos} where ${githubRepos.itemId} = ${items.id}))`;
