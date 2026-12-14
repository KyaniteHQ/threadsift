import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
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
import { batchedUnlessHeld } from "./x-reply-withdraw.ts";
import type { Withdrawal } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly, itemFileReads, keysRead } from "./x-withdraw-files.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

export type After = "absent" | "refresh";

export interface PlannedWithdrawal {
  readonly itemId: number;
  readonly after: After;
  readonly stillStored: SQL;
}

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

function refetchWrites(
  db: Database,
  itemId: number,
  { address, normalizedUrl }: Readonly<{ address: string; normalizedUrl: string }>,
  now: number,
) {
  return [
    reopenedFetch(db, eq(items.id, itemId), null),
    openingJob(db, { kind: "fetch", address, normalizedUrl, now }),
  ];
}

export async function withdrawnPost(
  ports: Readonly<WithdrawPorts>,
  { itemId, after, stillStored }: Readonly<PlannedWithdrawal>,
  now: number,
): Promise<Withdrawal> {
  const { db } = ports;
  const [fetchTarget] = await db
    .select({ address: items.originalUrl, normalizedUrl: items.normalizedUrl })
    .from(items)
    .where(eq(items.id, itemId));

  if (fetchTarget === undefined) return { kind: "skipped" };

  const refetch = after === "refresh" ? refetchWrites(db, itemId, fetchTarget, now) : [];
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
    stillStored,
  );

  if (written === "held" || written === "skipped") return { kind: written };

  const [texts, images, ...results] = written;

  await enqueueRows(ports, [
    ...departedJobRows(results, departure),
    ...openedRows(results, writes.length - 1, refetch.length === 0 ? 0 : 1),
  ]);
  await deletedFilesQuietly(ports, itemId, keysRead(texts, images));

  return { kind: "applied", removed: 1, refreshed: after === "refresh" ? 1 : 0 };
}
