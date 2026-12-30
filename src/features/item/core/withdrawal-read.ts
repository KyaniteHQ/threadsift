import { and, eq, getTableColumns, isNotNull, isNull, or, sql } from "drizzle-orm";

import { suppliedRead } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among, notInArray } from "../../../core/kernel/sql-expressions.ts";
import { libraryHoldRead } from "../../../core/library-hold/restore-hold.ts";
import {
  digestXPosts,
  digests,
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
      .where(
        and(
          eq(media.itemId, itemId),
          or(isNotNull(media.fileKey), and(eq(media.role, "photo"), eq(media.outcome, "failed"))),
        ),
      ),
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
  const [copies, hold, [item], held, staying, stored, authors, posts, replies, digest, supplied] =
    await db.batch([
      copiesOf(db, itemId),
      ...stateReads(db, itemId),
      ...markedCommentReads(db, itemId),
      db
        .selectDistinct({
          id: threadComments.id,
          body: threadComments.body,
          kept: threadComments.kept,
        })
        .from(threadComments)
        .where(xRepliesOf(itemId))
        .orderBy(threadComments.position),
      ...authorsShownReads(db, itemId),
      db
        .select({
          title: digests.title,
          keyPoints: digests.keyPoints,
          fromComments: digests.fromComments,
        })
        .from(digests)
        .where(eq(digests.itemId, itemId)),
      suppliedRead(db, itemId),
    ] as const);

  return {
    copies,
    restoring: hold.length > 0,
    item,
    comments: { held, staying },
    stored,
    digests: [
      ...digest,
      ...supplied.map(({ title, keyPoints }) => ({ title, keyPoints, fromComments: [] })),
    ],
    supplied: supplied.flatMap(({ keptComments }) => keptComments),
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
    db
      .select({
        id: digestXPosts.id,
        older: sql<boolean>`${digests.generation} < ${items.generation}`.mapWith(Boolean),
      })
      .from(digestXPosts)
      .innerJoin(digests, eq(digests.itemId, digestXPosts.itemId))
      .innerJoin(items, eq(items.id, digestXPosts.itemId))
      .where(eq(digestXPosts.itemId, itemId)),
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

export function repliesStored(
  db: Database,
  itemId: number,
  ids: ReadonlyArray<string>,
  passages: ReadonlyArray<string> = [],
) {
  const passing = new Set(passages);
  const counted = ids.filter((id) => !passing.has(id));

  const stored = () =>
    db
      .selectDistinct({ id: threadComments.id })
      .from(threadComments)
      .where(and(xRepliesOf(itemId), among(threadComments.id, counted)));
  const marked = db
    .selectDistinct({ id: sql<string>`${highlights.commentId}`.as("id") })
    .from(highlights)
    .where(
      and(
        eq(highlights.itemId, itemId),
        among(highlights.commentId, counted),
        notInArray(highlights.commentId, stored()),
      ),
    );

  return db.$count(stored().unionAll(marked).as("removed"));
}

export function markedXReplies(db: Database) {
  return db
    .select({ itemId: highlights.itemId, id: sql<string>`${highlights.commentId}`.as("id") })
    .from(highlights)
    .innerJoin(items, eq(items.id, highlights.itemId))
    .where(and(eq(items.source, "x"), isNotNull(highlights.commentId)));
}
