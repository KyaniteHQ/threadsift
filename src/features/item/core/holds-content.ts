import { sql } from "drizzle-orm";

import { githubRepos, items, threads } from "../../../core/schema/schema.ts";

export const HOLDS_POST = sql`(${items.postText} is not null or ${items.postTextKey} is not null or exists (select 1 from ${threads} where ${threads.itemId} = ${items.id}))`;

export const HOLDS_CONTENT = sql`(${HOLDS_POST} or exists (select 1 from ${githubRepos} where ${githubRepos.itemId} = ${items.id}))`;
