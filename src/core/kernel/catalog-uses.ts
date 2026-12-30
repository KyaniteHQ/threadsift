import { sql } from "drizzle-orm";

import { items, itemTags, tags, topics } from "../schema/schema.ts";

export const TOPIC_USES = sql<number>`(select count(*) from ${items} where ${items.topicId} = ${topics}.id)`;

export const TOPIC_IN_USE = sql`exists (select 1 from ${items} where ${items.topicId} = ${topics}.id)`;

export const TAG_USES = sql<number>`(select count(*) from ${itemTags} where ${itemTags.tagId} = ${tags}.id)`;

export const TAG_IN_USE = sql`exists (select 1 from ${itemTags} where ${itemTags.tagId} = ${tags}.id)`;
