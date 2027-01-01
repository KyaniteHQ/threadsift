import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../../../core/kernel/database.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { threadComments, xPosts } from "../../../core/schema/schema.ts";
import { highlightedComments } from "../../../core/x-verifications/highlighted-comments.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { latestGeneration } from "./thread-generation.ts";
import { ownerOf } from "./thread-store.ts";

type Compared = Pick<StoredThread, "nodes" | "posts">;

type Replies = "all" | "others";

const IdsSchema = z.array(z.string());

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

export async function storedReplyCounts(
  db: Database,
  itemId: number,
): Promise<Readonly<Record<Replies, number>>> {
  const [stored] = await db
    .select({ all: storedReplies(itemId, "all"), others: storedReplies(itemId, "others") })
    .from(sql`(select 1)`);

  return stored ?? { all: 0, others: 0 };
}

export async function storedXReplies(db: Database, itemId: number) {
  const byAuthor = sql<string>`(select json_group_array(distinct own.id) from ${threadComments} as own where own.item_id = ${itemId} and own.kind = 'comment' and own.by_author = 1)`;
  const [stored] = await db
    .select({
      all: storedReplies(itemId, "all"),
      others: storedReplies(itemId, "others"),
      highlighted: highlightedComments(itemId),
      byAuthor,
    })
    .from(sql`(select 1)`);

  return {
    all: stored?.all ?? 0,
    others: stored?.others ?? 0,
    highlighted: parsedJson(IdsSchema, stored?.highlighted ?? "") ?? [],
    byAuthor: new Set(parsedJson(IdsSchema, stored?.byAuthor ?? "") ?? []),
  };
}

export type StoredXReplies = Readonly<Awaited<ReturnType<typeof storedXReplies>>>;

export async function storedPlacesOf(
  db: Database,
  itemId: number,
  ids: ReadonlyArray<string>,
): Promise<{ readonly followUps: ReadonlySet<string>; readonly comments: ReadonlySet<string> }> {
  const [followUps, comments] = await db.batch([
    db
      .select({ id: xPosts.id })
      .from(xPosts)
      .where(and(eq(xPosts.itemId, itemId), eq(xPosts.role, "follow-up"))),
    db
      .selectDistinct({ id: threadComments.id })
      .from(threadComments)
      .where(
        and(
          eq(threadComments.itemId, itemId),
          eq(threadComments.kind, "comment"),
          among(threadComments.id, ids),
        ),
      ),
  ]);

  return {
    followUps: new Set(followUps.map(({ id }) => id)),
    comments: new Set(comments.map(({ id }) => id)),
  };
}

export async function fewerXRepliesThanStored(
  db: Database,
  itemId: number,
  thread: Readonly<Compared>,
): Promise<boolean> {
  const stored = await storedReplyCounts(db, itemId);

  return repliesOf(thread) < stored.all || repliesFromOthers(thread) < stored.others;
}

function holdsAllReplies(itemId: ItemId, thread: Readonly<Compared>): SQL {
  return sql`${repliesOf(thread)} >= ${storedReplies(itemId, "all")}`;
}

export function holdsAtLeastRepliesStoredAt(
  normalizedUrl: string,
  thread: Readonly<Compared>,
): SQL {
  return holdsAllReplies(ownerOf(normalizedUrl).id, thread);
}

export function holdsAtLeastStoredXReplies(itemId: number, thread: Readonly<Compared>): SQL {
  return sql`${holdsAllReplies(itemId, thread)} and ${repliesFromOthers(thread)} >= ${storedReplies(itemId, "others")}`;
}

export function holdsEveryStoredFollowUp(
  itemId: number,
  { posts }: Readonly<Pick<Compared, "posts">>,
): SQL {
  const held = posts.flatMap(({ id, role }) => (role === "follow-up" ? [id] : []));

  return sql`not exists (select 1 from ${xPosts} as joined where joined.item_id = ${itemId} and joined.role = 'follow-up' and joined.id not in (select value from json_each(${JSON.stringify(held)})))`;
}
