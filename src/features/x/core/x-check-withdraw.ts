import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  highlights,
  items,
  media,
  searchParts,
  threadComments,
  threads,
  xVerifications,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { itemTextReplaced } from "../../item/core/item-text-replaced.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { departedJobRows, departingOverview } from "../../wiki/core/topic-departure.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";
import { plannedBatch, revisionHolds } from "./x-reply-withdraw.ts";
import type { Ledger, Revision, Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly, itemFileReads, keysRead } from "./x-withdraw-files.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

export type After = "absent" | "refresh";

const CONTENT_PARTS: ReadonlyArray<SearchPartKind> = ["title", "post-text", "comment", "highlight"];

function contentWrites(db: Database, itemId: number): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...closeItemJobs(db, sql`${itemId}`),
    db
      .delete(searchParts)
      .where(
        and(
          eq(searchParts.itemId, itemId),
          sql`${searchParts.kind} in (select value from json_each(${JSON.stringify(CONTENT_PARTS)}))`,
        ),
      ),
    db.delete(highlights).where(eq(highlights.itemId, itemId)),
    db.delete(threadComments).where(eq(threadComments.itemId, itemId)),
    db.delete(threads).where(eq(threads.itemId, itemId)),
    db.delete(media).where(eq(media.itemId, itemId)),
    db.delete(xVerifications).where(eq(xVerifications.itemId, itemId)),
  ];
}

function clearedItem(db: Database, itemId: number, after: After) {
  return db
    .update(items)
    .set({
      postText: null,
      postTextKey: null,
      title: null,
      author: null,
      postedAt: null,
      topicId: null,
      pendingDigest: null,
      digestFailure: null,
      generation: sql`${items.generation} + 1`,
      fetch: "status",
      xNote: after === "refresh" ? null : "x-post-absent",
      reason: null,
    })
    .where(eq(items.id, itemId));
}

interface FetchTarget {
  readonly address: string;
  readonly normalizedUrl: string;
}

function refetchWrites(db: Database, itemId: number, target: Readonly<FetchTarget>, now: number) {
  return [
    reopenedFetch(db, eq(items.id, itemId), null),
    openingJob(db, {
      kind: "fetch",
      address: target.address,
      normalizedUrl: target.normalizedUrl,
      now,
    }),
  ] as const;
}

export async function withdrawnPost(
  ports: Readonly<WithdrawPorts>,
  ledger: Readonly<Ledger>,
  revision: Readonly<Revision>,
  after: After,
  now: number,
): Promise<Withdrawn> {
  const { db } = ports;
  const { itemId } = revision;
  const [target] = await db
    .select({ address: items.originalUrl, normalizedUrl: items.normalizedUrl })
    .from(items)
    .where(eq(items.id, itemId));

  if (target === undefined) return "superseded";

  const refetch = after === "refresh" ? refetchWrites(db, itemId, target, now) : [];
  const departure = departingOverview(db, itemId, sql`null`);
  const writes = [
    ...departure,
    ...derivedWrites(db, itemId, now),
    ...contentWrites(db, itemId),
    clearedItem(db, itemId, after),
    ...itemTextReplaced(db, eq(items.id, itemId), null),
    ...refetch,
  ] as const;
  const tally = ledger.tallied({ removed: 1, refreshed: refetch.length === 0 ? 0 : 1 });
  const held = await plannedBatch(db, ledger, revisionHolds(revision), [
    ...itemFileReads(db, itemId),
    ...writes,
    tally,
  ] as const);

  if (held === "held" || held === "superseded") return held;

  const [texts, images, ...results] = held;

  await enqueueRows(ports, [
    ...departedJobRows(results, departure),
    ...openedRows(results, writes.length - 1, refetch.length === 0 ? 0 : 1),
  ]);
  await deletedFilesQuietly(ports, itemId, keysRead(texts, images));

  return "withdrawn";
}
