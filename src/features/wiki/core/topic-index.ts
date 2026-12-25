import { asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import type { TopicIndex } from "../../../core/contract/topic-index-contract.ts";
import { overviewLine } from "../../../core/contract/topic-overview-contract.ts";
import { TOPIC_USES } from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { TOPIC_COLOR, items, topicPages, topics } from "../../../core/schema/schema.ts";
import { shelfItemOf, shelfItems } from "../../item/core/shelf-item.ts";
import { HAS_IMAGE } from "../../media/core/media-reads.ts";

const after = (cursor: string | null) => (cursor === null ? undefined : gt(topics.key, cursor));

export function topicIndexRows(db: Database, cursor: string | null, limit: number) {
  return db
    .select({
      id: topics.id,
      key: topics.key,
      name: topics.name,
      color: TOPIC_COLOR,
      itemCount: TOPIC_USES,
      overview: topicPages.overview,
    })
    .from(topics)
    .leftJoin(topicPages, eq(topicPages.topicId, topics.id))
    .where(after(cursor))
    .orderBy(asc(topics.key))
    .limit(limit);
}

function facesOfPage(db: Database, cursor: string | null) {
  const face = db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.topicId, topics.id))
    .orderBy(desc(HAS_IMAGE), desc(items.savedAt), desc(items.id))
    .limit(1);

  const faces = db
    .select({ id: sql<number | null>`${face}` })
    .from(topics)
    .where(after(cursor))
    .orderBy(asc(topics.key))
    .limit(PAGE_SIZE);

  return shelfItems(db).where(inArray(items.id, faces));
}

export async function readTopicIndex(db: Database, cursor: string | null): Promise<TopicIndex> {
  const [rows, faces, [totals]] = await db.batch([
    topicIndexRows(db, cursor, PAGE_SIZE + 1),
    facesOfPage(db, cursor),
    db.select({ total: count() }).from(topics),
  ]);

  const page = pageTail(rows, PAGE_SIZE, ({ key }) => key);
  const faceOf = new Map(faces.map((row) => [row.digestTopicKey, shelfItemOf(row)]));

  return {
    topics: page.items.map(({ key, name, color, itemCount, overview }) => {
      const {
        id: itemId = null,
        image = null,
        source = null,
        cover = null,
      } = faceOf.get(key) ?? {};

      return {
        key,
        name,
        color,
        itemCount,
        overviewLine: overview === null ? null : overviewLine(overview),
        itemId,
        image,
        source,
        cover,
      };
    }),
    total: totals?.total ?? 0,
    next: page.next,
  };
}
