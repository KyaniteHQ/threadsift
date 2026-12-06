import { eq, inArray, or, sql } from "drizzle-orm";

import { itemFilesPrefix } from "../../../core/contract/file-keys.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import { listedKeys } from "../../../core/kernel/file-pages.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { enqueueRows, openedRows } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  digests,
  highlights,
  itemTags,
  items,
  logEntries,
  media,
  relatedItems,
  searchParts,
  threadComments,
  threads,
  xVerifications,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { departingOverview } from "../../wiki/core/topic-departure.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

const X_PART_KINDS: readonly SearchPartKind[] = [
  "title",
  "post-text",
  "digest-title",
  "summary",
  "tags",
  "comment",
  "highlight",
];

async function deletedFilesQuietly(ports: Readonly<WithdrawPorts>, itemId: number): Promise<void> {
  try {
    const keys = await listedKeys(ports.files, itemFilesPrefix(itemId));

    if (keys.length > 0) await ports.files.delete(keys);
  } catch (error) {
    logFailure("item-files-not-deleted", { itemId }, error);
  }
}

export async function withdrawnPost(ports: Readonly<WithdrawPorts>, itemId: number): Promise<void> {
  const { db } = ports;
  const departure = departingOverview(db, itemId, sql`null`);
  const results = await db.batch([
    ...departure,
    ...STALE.itemDeleted(db, itemId),
    ...closeItemJobs(db, sql`${itemId}`),
    db
      .delete(searchParts)
      .where(
        sql`${searchParts.itemId} = ${itemId} and ${inArray(searchParts.kind, [...X_PART_KINDS])}`,
      ),
    db.delete(logEntries).where(eq(logEntries.itemId, itemId)),
    db.delete(highlights).where(eq(highlights.itemId, itemId)),
    db
      .delete(relatedItems)
      .where(or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId))),
    db.delete(itemTags).where(eq(itemTags.itemId, itemId)),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    db.delete(threadComments).where(eq(threadComments.itemId, itemId)),
    db.delete(threads).where(eq(threads.itemId, itemId)),
    db.delete(media).where(eq(media.itemId, itemId)),
    db.delete(xVerifications).where(eq(xVerifications.itemId, itemId)),
    db
      .update(items)
      .set({
        postText: null,
        postTextKey: null,
        title: null,
        topicId: null,
        pendingDigest: null,
        digestFailed: false,
        generation: sql`${items.generation} + 1`,
        fetch: "status",
        xNote: "x-post-absent",
        reason: null,
      })
      .where(eq(items.id, itemId)),
  ] as const);

  await enqueueRows(ports, openedRows(results, departure.length - 1, 1));
  await deletedFilesQuietly(ports, itemId);
}
