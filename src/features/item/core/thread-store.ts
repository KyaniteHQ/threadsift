import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { ThreadSource } from "../../../core/contract/item-contract.ts";
import { digestGenerationBy } from "../../../core/digest-state/digest-stored.ts";
import type { DigestRule } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { highlights, items, threadComments, threads } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import type { ThreadNode } from "../../source/core/thread-rows.ts";
import { publishedGeneration } from "./thread-generation.ts";
import { authorWrites } from "./x-author-rows.ts";
import { postWrites } from "./x-post-rows.ts";

const COMMENT_ITEM = sql`${threadComments}.item_id`;

type CommentItem = number | Readonly<SQLWrapper>;

function covered(rule: DigestRule, itemId: CommentItem): SQL {
  return sql`${threadComments}.generation in (${publishedGeneration(itemId, rule)})`;
}

export function keptByDigest(
  rule: DigestRule = "current",
  itemId: CommentItem = COMMENT_ITEM,
): SQL<boolean> {
  return rule === "stored"
    ? sql<boolean>`(${threadComments.kept} = 1)`
    : sql<boolean>`(${threadComments.kept} = 1 and ${covered(rule, itemId)})`;
}

export const HIGHLIGHTED_COMMENT = sql<boolean>`exists (select 1 from ${highlights} where ${highlights.itemId} = ${threadComments}.item_id and ${highlights.status} = 'attached' and ${highlights.commentId} = ${threadComments}.id)`;

export function commentReadable(
  rule: DigestRule = "current",
  itemId: CommentItem = COMMENT_ITEM,
): SQL<boolean> {
  return sql<boolean>`(${keptByDigest(rule, itemId)} or ${HIGHLIGHTED_COMMENT} or (${threadComments.eligible} = 1 and not ${covered(rule, itemId)}))`;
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
  const published = digestGenerationBy(owner.id, "stored");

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

interface HeaderColumns {
  readonly linkedUrl: string | null;
  readonly postLink: string | null;
  readonly archivedAt: number | null;
  readonly xApiRead: boolean;
}

function headerColumnsOf(thread: Readonly<StoredThread>): HeaderColumns {
  switch (thread.source) {
    case "reddit": {
      const { linkedUrl, postLink, archivedAt } = thread;

      return {
        linkedUrl,
        postLink,
        archivedAt,
        xApiRead: false,
      };
    }

    case "x": {
      const { xApiRead } = thread;

      return { linkedUrl: null, postLink: null, archivedAt: null, xApiRead };
    }

    default: {
      return thread satisfies never;
    }
  }
}

function headerInsert(db: Database, owner: Readonly<Owner>, thread: Readonly<StoredThread>) {
  const { linkedUrl, postLink, archivedAt, xApiRead } = headerColumnsOf(thread);

  return db.insert(threads).select(
    db
      .select({
        itemId: sql<number>`${owner.id}`.as("item_id"),
        source: sql<ThreadSource>`${owner.source}`.as("source"),
        generation: sql<number>`${owner.generation}`.as("generation"),
        reported: sql<number | null>`${thread.reported}`.as("reported"),
        archivedAt: sql<number | null>`${archivedAt}`.as("archived_at"),
        linkedUrl: sql<string | null>`${linkedUrl}`.as("linked_url"),
        postLink: sql<string | null>`${postLink}`.as("post_link"),
        xApiRead: sql<boolean>`${xApiRead ? 1 : 0}`.as("x_api_read"),
      })
      .from(sql`(select 1)`)
      .where(sql`1`),
  );
}

function fieldOf<Name extends keyof ThreadNode>(name: Name) {
  return sql<ThreadNode[Name]>`json_extract(value, ${sql.raw(`'$.${name}'`)})`;
}

function commentInsert(db: Database, owner: Readonly<Owner>, json: string) {
  return db.insert(threadComments).select(
    db
      .select({
        itemId: sql<number>`${owner.id}`.as("item_id"),
        source: sql<ThreadSource>`${owner.source}`.as("source"),
        generation: sql<number>`${owner.generation}`.as("generation"),
        position: fieldOf("position").as("position"),
        id: fieldOf("id").as("id"),
        parentId: fieldOf("parentId").as("parent_id"),
        depth: fieldOf("depth").as("depth"),
        kind: fieldOf("kind").as("kind"),
        author: fieldOf("author").as("author"),
        body: fieldOf("body").as("body"),
        score: fieldOf("score").as("score"),
        postedAt: fieldOf("postedAt").as("posted_at"),
        eligible: fieldOf("eligible").as("eligible"),
        byAuthor: fieldOf("byAuthor").as("by_author"),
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
    byAuthor: sql`excluded.by_author`,
  },
};

export function threadWrites(
  db: Database,
  owner: Readonly<Owner>,
  thread: Readonly<StoredThread>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...supersededDeletes(db, owner),
    headerInsert(db, owner, thread).onConflictDoUpdate(REFRESHED_HEADER),
    ...jsonArrays(thread.nodes.map((node) => JSON.stringify(node))).map((json) =>
      commentInsert(db, owner, json).onConflictDoUpdate(REFRESHED_COMMENT),
    ),
    ...(thread.source === "x"
      ? [...postWrites(db, owner.id, thread), ...authorWrites(db, owner.id, thread)]
      : []),
  ];
}
