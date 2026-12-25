import { and, eq, getTableColumns, isNotNull, isNull, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { libraryHoldRead } from "../../../core/library-hold/restore-hold.ts";
import {
  digestXPosts,
  highlights,
  itemRevisions,
  items,
  media,
  threadComments,
  xAuthors,
  xPosts,
} from "../../../core/schema/schema.ts";
import { copiesOf } from "../../../core/stored-files/item-file-objects.ts";
import { latestGeneration } from "./thread-generation.ts";
import { xRepliesOf } from "./thread-removal.ts";

function stateReads(db: Database, itemId: number) {
  const state = db
    .select({
      normalizedUrl: items.normalizedUrl,
      originalUrl: items.originalUrl,
      postText: items.postText,
      generation: items.generation,
      revision: itemRevisions.revision,
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, itemId));

  return [libraryHoldRead(db), state] as const;
}

function markedCommentReads(db: Database, itemId: number) {
  return [
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .where(and(eq(highlights.itemId, itemId), isNotNull(highlights.commentId)))
      .orderBy(highlights.id),
    db
      .select({ id: threadComments.id, body: threadComments.body })
      .from(threadComments)
      .where(
        and(
          eq(threadComments.itemId, itemId),
          sql`${threadComments.generation} is (${latestGeneration(itemId)})`,
          sql`${threadComments.id} in (select ${highlights.commentId} from ${highlights} where ${highlights.itemId} = ${itemId})`,
        ),
      ),
  ] as const;
}

function passageReads(db: Database, itemId: number) {
  return [
    db.select().from(xPosts).where(eq(xPosts.itemId, itemId)).orderBy(xPosts.position),
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .where(and(eq(highlights.itemId, itemId), isNull(highlights.commentId)))
      .orderBy(highlights.id),
    db
      .select({ id: media.id, key: media.fileKey })
      .from(media)
      .where(and(eq(media.itemId, itemId), isNotNull(media.fileKey))),
  ] as const;
}

function authorsShownReads(db: Database, itemId: number) {
  return [
    db
      .select({
        handle: xAuthors.handle,
        pictureMediaId: xAuthors.pictureMediaId,
        key: media.fileKey,
      })
      .from(xAuthors)
      .leftJoin(
        media,
        and(eq(media.id, xAuthors.pictureMediaId), eq(media.itemId, xAuthors.itemId)),
      )
      .where(eq(xAuthors.itemId, itemId)),
    db
      .select({ id: xPosts.id, author: xPosts.author })
      .from(xPosts)
      .where(eq(xPosts.itemId, itemId)),
    db
      .select({
        id: threadComments.id,
        author: threadComments.author,
        latest: sql<number>`${threadComments.generation} is (${latestGeneration(itemId)})`,
      })
      .from(threadComments)
      .where(eq(threadComments.itemId, itemId)),
  ] as const;
}

export async function replyWithdrawalRead(db: Database, itemId: number) {
  const [copies, hold, [item], held, staying, stored, authors, posts, replies] = await db.batch([
    copiesOf(db, itemId),
    ...stateReads(db, itemId),
    ...markedCommentReads(db, itemId),
    db
      .select({ id: threadComments.id, body: threadComments.body, kept: threadComments.kept })
      .from(threadComments)
      .where(xRepliesOf(itemId))
      .orderBy(threadComments.position),
    ...authorsShownReads(db, itemId),
  ] as const);

  return {
    copies,
    restoring: hold.length > 0,
    item,
    comments: { held, staying },
    stored,
    shown: { authors, posts, replies },
  };
}

export async function passageWithdrawalRead(db: Database, itemId: number) {
  const [
    copies,
    hold,
    [item],
    marked,
    staying,
    posts,
    held,
    files,
    authors,
    authored,
    replies,
    digested,
  ] = await db.batch([
    copiesOf(db, itemId),
    ...stateReads(db, itemId),
    ...markedCommentReads(db, itemId),
    ...passageReads(db, itemId),
    ...authorsShownReads(db, itemId),
    db.select({ id: digestXPosts.id }).from(digestXPosts).where(eq(digestXPosts.itemId, itemId)),
  ] as const);

  return {
    copies,
    restoring: hold.length > 0,
    item,
    comments: { held: marked, staying },
    stored: { posts, held, files, shown: { authors, posts: authored, replies } },
    digested,
  };
}

export function repliesStored(db: Database, itemId: number, ids: ReadonlyArray<string>) {
  return db.$count(threadComments, and(xRepliesOf(itemId), among(threadComments.id, ids)));
}
