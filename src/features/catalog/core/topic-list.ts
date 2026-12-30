import { and, asc, gt } from "drizzle-orm";

import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import type { TopicList } from "../../../core/contract/topic-list-contract.ts";
import { TOPIC_IN_USE, TOPIC_USES } from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { topics } from "../../../core/schema/schema.ts";

export async function readTopicList(db: Database, cursor: string | null): Promise<TopicList> {
  const rows = await db
    .select({ key: topics.key, name: topics.name, itemCount: TOPIC_USES })
    .from(topics)
    .where(and(TOPIC_IN_USE, cursor === null ? undefined : gt(topics.key, cursor)))
    .orderBy(asc(topics.key))
    .limit(PAGE_SIZE + 1);
  const page = pageTail(rows, PAGE_SIZE, ({ key }) => key);

  return {
    topics: page.items.map(({ name, itemCount }) => ({ name, itemCount })),
    next: page.next,
  };
}
