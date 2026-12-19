import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { ThreadSource } from "../../../core/contract/item-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digestGeneration } from "../../../core/kernel/digest-stored.ts";
import type { DigestRule } from "../../../core/kernel/digest-stored.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { highlights, items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { attributionOf } from "./stored-thread.ts";
import type { StoredThread } from "./stored-thread.ts";
import { publishedGeneration, readGeneration } from "./thread-generation.ts";
import { jsonArrays, rowJson } from "./thread-rows.ts";

function covered(rule: DigestRule): SQL {
  return sql`${threadComments}.generation in (${publishedGeneration(sql`${threadComments}.item_id`, rule)})`;
}

export function keptByDigest(rule: DigestRule = "current"): SQL<boolean> {
  return rule === "stored"
    ? sql<boolean>`(${threadComments.kept} = 1)`
    : sql<boolean>`(${threadComments.kept} = 1 and ${covered(rule)})`;
}

export function commentReadable(rule: DigestRule = "current"): SQL<boolean> {
  const held = sql`exists (select 1 from ${highlights} where ${highlights.itemId} = ${threadComments}.item_id and ${highlights.status} = 'attached' and ${highlights.commentId} = ${threadComments}.id)`;

  return sql<boolean>`(${keptByDigest(rule)} or ${held} or (${threadComments.eligible} = 1 and not ${covered(rule)}))`;
}

export interface Owner {
  readonly id: Readonly<SQLWrapper>;
  readonly source: Readonly<SQLWrapper>;
  readonly generation: Readonly<SQLWrapper>;
}

export function ownerOfItem(itemId: number): Owner {
  return {
    id: sql`${itemId}`,
    source: sql`(select ${items.source} from ${items} where ${items.id} = ${itemId})`,
    generation: sql`(select ${items.generation} from ${items} where ${items.id} = ${itemId})`,
  };
}

export function ownerOf(normalizedUrl: string): Owner {
  const at = sql`from ${items} where ${items.normalizedUrl} = ${normalizedUrl}`;

  return {
    id: sql`(select ${items.id} ${at})`,
    source: sql`(select ${items.source} ${at})`,
    generation: sql`(select ${items.generation} ${at})`,
  };
}

function supersededDeletes(db: Database, owner: Readonly<Owner>) {
  const published = digestGeneration(owner.id);

  return [
    db
      .delete(threadComments)
      .where(
        and(
          eq(threadComments.itemId, owner.id),
          sql`${threadComments.generation} is not ${published}`,
        ),
      ),
    db
      .delete(threads)
      .where(and(eq(threads.itemId, owner.id), sql`${threads.generation} is not ${published}`)),
  ];
}

function headerInsert(
  db: Database,
  owner: Readonly<Owner>,
  {
    reported,
    linkedUrl,
    postLink,
    followUps,
    followUpIds,
    xApiRead,
    authors,
  }: Readonly<
    Pick<
      StoredThread,
      "reported" | "linkedUrl" | "postLink" | "followUps" | "followUpIds" | "xApiRead" | "authors"
    >
  >,
  archivedAt: number | null,
  images: ReadonlyArray<{ readonly sourceUrl: string; readonly fileKey: string | null }>,
) {
  const attribution = attributionOf(authors, images);

  return db.insert(threads).select(
    db
      .select({
        itemId: sql<number>`${owner.id}`.as("item_id"),
        source: sql<ThreadSource>`${owner.source}`.as("source"),
        generation: sql<number>`${owner.generation}`.as("generation"),
        reported: sql<number | null>`${reported}`.as("reported"),
        archivedAt: sql<number | null>`${archivedAt}`.as("archived_at"),
        linkedUrl: sql<string | null>`${linkedUrl}`.as("linked_url"),
        postLink: sql<string | null>`${postLink}`.as("post_link"),
        followUps: sql<number>`${followUps ?? 0}`.as("follow_ups"),
        followUpIds:
          sql<ReadonlyArray<string> | null>`${sql.param(followUpIds === undefined || followUpIds.length === 0 ? null : followUpIds, threads.followUpIds)}`.as(
            "follow_up_ids",
          ),
        xAttribution: sql<typeof attribution>`${sql.param(attribution, threads.xAttribution)}`.as(
          "x_attribution",
        ),
        xApiRead: sql<boolean>`${xApiRead ? 1 : 0}`.as("x_api_read"),
      })
      .from(sql`(select 1)`)
      .where(sql`1`),
  );
}

function commentInsert(db: Database, owner: Readonly<Owner>, json: string) {
  return db.insert(threadComments).select(
    db
      .select({
        itemId: sql<number>`${owner.id}`.as("item_id"),
        source: sql<ThreadSource>`${owner.source}`.as("source"),
        generation: sql<number>`${owner.generation}`.as("generation"),
        position: sql<number>`json_extract(value, '$.position')`.as("position"),
        id: sql<string>`json_extract(value, '$.id')`.as("id"),
        parentId: sql<string | null>`json_extract(value, '$.parentId')`.as("parent_id"),
        depth: sql<number>`json_extract(value, '$.depth')`.as("depth"),
        kind: sql<"comment" | "more">`json_extract(value, '$.kind')`.as("kind"),
        author: sql<string | null>`json_extract(value, '$.author')`.as("author"),
        body: sql<string | null>`json_extract(value, '$.body')`.as("body"),
        score: sql<number | null>`json_extract(value, '$.score')`.as("score"),
        postedAt: sql<number | null>`json_extract(value, '$.postedAt')`.as("posted_at"),
        eligible: sql<boolean>`json_extract(value, '$.eligible')`.as("eligible"),
        kept: sql<boolean>`0`.as("kept"),
      })
      .from(sql`json_each(${json})`)
      .where(sql`1`),
  );
}

const REFRESHED_HEADER = {
  target: [threads.itemId, threads.generation],
  set: {
    reported: sql`excluded.reported`,
    archivedAt: sql`excluded.archived_at`,
    linkedUrl: sql`excluded.linked_url`,
    postLink: sql`excluded.post_link`,
    followUps: sql`excluded.follow_ups`,
    followUpIds: sql`excluded.follow_up_ids`,
    xAttribution: sql`excluded.x_attribution`,
    xApiRead: sql`excluded.x_api_read`,
  },
};

const REFRESHED_COMMENT = {
  target: [threadComments.itemId, threadComments.generation, threadComments.position],
  set: {
    id: sql`excluded.id`,
    parentId: sql`excluded.parent_id`,
    depth: sql`excluded.depth`,
    kind: sql`excluded.kind`,
    author: sql`excluded.author`,
    body: sql`excluded.body`,
    score: sql`excluded.score`,
    postedAt: sql`excluded.posted_at`,
    eligible: sql`excluded.eligible`,
  },
};

export function threadWrites(
  db: Database,
  owner: Readonly<Owner>,
  thread: Readonly<StoredThread>,
  archivedAt: number | null,
  images: ReadonlyArray<{ readonly sourceUrl: string; readonly fileKey: string | null }> = [],
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...supersededDeletes(db, owner),
    headerInsert(db, owner, thread, archivedAt, images).onConflictDoUpdate(REFRESHED_HEADER),
    ...jsonArrays(thread.nodes.map((node) => rowJson(node))).map((json) =>
      commentInsert(db, owner, json).onConflictDoUpdate(REFRESHED_COMMENT),
    ),
  ];
}

export function holdsNoThread(db: Database, itemId: number): Promise<boolean> {
  return guardHolds(db, noThreadFor(itemId));
}

export function noThreadFor(itemId: number | Readonly<SQLWrapper>): SQL {
  return sql`${readGeneration(itemId)} is null`;
}

export function hasNoThread(normalizedUrl: string): SQL {
  return noThreadFor(ownerOf(normalizedUrl).id);
}

export function awaitsThread(normalizedUrl: string): SQL {
  return sql`exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl}) and ${hasNoThread(normalizedUrl)}`;
}

export function repliesOf({
  nodes,
  followUps = 0,
}: Readonly<Pick<StoredThread, "nodes" | "followUps">>): number {
  return nodes.filter(({ kind }) => kind === "comment").length + followUps;
}

function sameAuthor(author: string | null, handle: string): boolean {
  return author?.toLowerCase() === handle.toLowerCase();
}

export function repliesFromOthers({
  nodes,
  author,
}: Readonly<Pick<StoredThread, "nodes" | "author">>): number {
  return nodes.filter(
    (node) => node.kind === "comment" && (author === null || !sameAuthor(node.author, author)),
  ).length;
}

function storedReplies(
  itemId: number | Readonly<SQLWrapper>,
  incomingAuthor: string | null = null,
) {
  const generation = sql`max(coalesce((select max(newest.generation) from ${threadComments} as newest where newest.item_id = ${itemId} and newest.kind = 'comment'), -1), coalesce((select max(joined.generation) from ${threads} as joined where joined.item_id = ${itemId} and joined.follow_ups > 0), -1))`;
  const storedAuthor = sql`coalesce((select ${items.author} from ${items} where ${items.id} = ${itemId}), ${incomingAuthor})`;
  const byOthers =
    incomingAuthor === null ? sql`` : sql` and lower(kept.author) is not lower(${storedAuthor})`;
  const followUps =
    incomingAuthor === null
      ? sql`coalesce((select stored.follow_ups from ${threads} as stored where stored.item_id = ${itemId} and stored.generation = ${generation}), 0)`
      : sql`0`;

  return sql<number>`((select count(*) from ${threadComments} as kept where kept.item_id = ${itemId} and kept.kind = 'comment' and kept.generation = ${generation}${byOthers}) + ${followUps})`;
}

export function holdsAtLeastStored(itemId: number | Readonly<SQLWrapper>, replies: number) {
  return sql`${replies} >= ${storedReplies(itemId)}`;
}

export function holdsAtLeastStoredFromOthers(
  itemId: number | Readonly<SQLWrapper>,
  thread: Readonly<Pick<StoredThread, "nodes" | "author">>,
) {
  return thread.author === null
    ? sql`1`
    : sql`${repliesFromOthers(thread)} >= ${storedReplies(itemId, thread.author)}`;
}

export async function storedReplyCount(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  incomingAuthor: string | null = null,
): Promise<number> {
  const [row] = await db
    .select({ stored: storedReplies(itemId, incomingAuthor) })
    .from(sql`(select 1)`);

  return row?.stored ?? 0;
}

export async function fewerThanStored(
  db: Database,
  owner: Readonly<Owner>,
  thread: Readonly<Pick<StoredThread, "nodes" | "followUps">>,
): Promise<boolean> {
  return repliesOf(thread) < (await storedReplyCount(db, owner.id));
}

export async function fewerFromOthersThanStored(
  db: Database,
  owner: Readonly<Owner>,
  thread: Readonly<Pick<StoredThread, "nodes" | "author">>,
): Promise<boolean> {
  return (
    thread.author !== null &&
    repliesFromOthers(thread) < (await storedReplyCount(db, owner.id, thread.author))
  );
}
