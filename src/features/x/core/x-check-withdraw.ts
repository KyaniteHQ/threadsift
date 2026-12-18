import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { enqueueRows, openedRows, openingItemJob } from "../../../core/kernel/job-rows.ts";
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
import type { Counted, Holding } from "./x-check-state.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";
import { batchedUnlessHeld } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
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

function refetchWrites(db: Database, itemId: number, address: string, now: number) {
  return [
    reopenedFetch(db, eq(items.id, itemId), null),
    openingItemJob(db, { kind: "fetch", address, now, where: eq(items.id, itemId) }),
  ] as const;
}

function countedWithdrawal(db: Database, itemId: number, after: After): Counted {
  const stored = eq(items.id, itemId);

  if (after === "refresh") {
    const refetched = db.$count(items, stored);

    return { removed: refetched, refreshed: refetched };
  }

  const withdrawn = and(
    stored,
    or(
      sql`${items.xNote} is not 'x-post-absent'`,
      isNotNull(items.postText),
      isNotNull(items.postTextKey),
      isNotNull(items.title),
      sql`exists (select 1 from ${threads} where ${threads.itemId} = ${items.id})`,
      sql`exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${items.id})`,
      sql`exists (select 1 from ${media} where ${media.itemId} = ${items.id})`,
    ),
  );

  return { removed: db.$count(items, withdrawn), refreshed: 0 };
}

export async function withdrawnPost(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  after: After,
  now: number,
  holding: Readonly<Holding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const [fetchTarget] = await db
    .select({ address: items.originalUrl })
    .from(items)
    .where(eq(items.id, itemId));

  if (fetchTarget === undefined) return "withdrawn";

  const refetch = after === "refresh" ? refetchWrites(db, itemId, fetchTarget.address, now) : [];
  const departure = departingOverview(db, itemId, sql`null`);
  const writes = [
    ...departure,
    ...derivedWrites(db, itemId, now),
    ...contentWrites(db, itemId),
    clearedItem(db, itemId, after),
    ...itemTextReplaced(db, eq(items.id, itemId), null),
    ...refetch,
  ] as const;
  const written = await batchedUnlessHeld(
    db,
    [...itemFileReads(db, itemId), ...writes] as const,
    holding,
    countedWithdrawal(db, itemId, after),
  );

  if (written === "held") return "held";

  const [texts, images, ...results] = written;

  await enqueueRows(ports, [
    ...departedJobRows(results, departure),
    ...openedRows(results, writes.length - 1, refetch.length === 0 ? 0 : 1),
  ]);
  await deletedFilesQuietly(ports, itemId, keysRead(texts, images));

  return "withdrawn";
}
