import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { threadComments, xPosts } from "../../../core/schema/schema.ts";
import type { StoredThread, XThread } from "../../thread/core/stored-thread.ts";
import { latestGeneration } from "../../thread/core/thread-generation.ts";

type Compared = Pick<XThread, "nodes" | "posts">;

type Replies = "all" | "others";

type ItemId = number | Readonly<SQLWrapper>;

function repliesOf({ nodes, posts }: Readonly<Compared>): number {
  return (
    nodes.filter(({ kind }) => kind === "comment").length +
    posts.filter(({ role }) => role === "follow-up").length
  );
}

function repliesFromOthers({ nodes }: Readonly<Pick<StoredThread, "nodes">>): number {
  return nodes.filter((node) => node.kind === "comment" && !node.byAuthor).length;
}

function storedReplies(itemId: ItemId, replies: Replies) {
  const joined = sql`(select count(*) from ${xPosts} as joined where joined.item_id = ${itemId} and joined.role = 'follow-up')`;
  const commented = sql`(select max(newest.generation) from ${threadComments} as newest where newest.item_id = ${itemId} and newest.kind = 'comment')`;
  const generation = sql`(case when ${joined} > 0 then (${latestGeneration(itemId)}) else ${commented} end)`;
  const byOthers = replies === "others" ? sql` and kept.by_author = 0` : sql``;
  const followUps = replies === "all" ? joined : sql`0`;

  return sql<number>`((select count(*) from ${threadComments} as kept where kept.item_id = ${itemId} and kept.kind = 'comment' and kept.generation = ${generation}${byOthers}) + ${followUps})`;
}

async function storedReplyCount(db: Database, itemId: number, replies: Replies): Promise<number> {
  const [row] = await db.select({ stored: storedReplies(itemId, replies) }).from(sql`(select 1)`);

  return row?.stored ?? 0;
}

export async function storedReplyCounts(
  db: Database,
  itemId: number,
): Promise<Readonly<Record<Replies, number>>> {
  const [all, others] = await Promise.all([
    storedReplyCount(db, itemId, "all"),
    storedReplyCount(db, itemId, "others"),
  ]);

  return { all, others };
}

export async function fewerXRepliesThanStored(
  db: Database,
  itemId: number,
  thread: Readonly<Compared>,
): Promise<boolean> {
  return (
    repliesOf(thread) < (await storedReplyCount(db, itemId, "all")) ||
    repliesFromOthers(thread) < (await storedReplyCount(db, itemId, "others"))
  );
}

export function holdsAtLeastAllStoredReplies(itemId: ItemId, thread: Readonly<Compared>): SQL {
  return sql`${repliesOf(thread)} >= ${storedReplies(itemId, "all")}`;
}

export function holdsAtLeastStoredXReplies(itemId: number, thread: Readonly<Compared>): SQL {
  return sql`${holdsAtLeastAllStoredReplies(itemId, thread)} and ${repliesFromOthers(thread)} >= ${storedReplies(itemId, "others")}`;
}
