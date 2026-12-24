import { and, eq, sql } from "drizzle-orm";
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
  xAuthors,
  xPosts,
  xVerifications,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { itemTextReplaced } from "../../item/core/item-text-replaced.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { departedJobRows, departingOverview } from "../../wiki/core/topic-departure.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";
import { awaitsWithdrawal, batchedUnlessHeld, unmoved } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly, itemFileReads, keysRead } from "./x-withdraw-files.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

type After =
  | "absent"
  | { readonly kind: "refresh"; readonly address: string; readonly revision: number };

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
    db.delete(xPosts).where(eq(xPosts.itemId, itemId)),
    db.delete(xAuthors).where(eq(xAuthors.itemId, itemId)),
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
      generation: sql`${items.generation} + 1`,
      fetch: "status",
      xNote: after === "absent" ? "x-post-absent" : null,
      reason: null,
    })
    .where(eq(items.id, itemId));
}

function refetchWrites(db: Database, itemId: number, address: string, now: number) {
  return [
    reopenedFetch(db, eq(items.id, itemId)),
    openingItemJob(db, { kind: "fetch", address, now, where: eq(items.id, itemId) }),
  ] as const;
}

function countedWithdrawal(db: Database, itemId: number, after: After): Counted {
  const stored = eq(items.id, itemId);

  if (after !== "absent") {
    const refetched = db.$count(items, stored);

    return { removed: refetched, refreshed: refetched };
  }

  return { removed: db.$count(items, and(stored, awaitsWithdrawal())), refreshed: 0 };
}

export async function withdrawnPost(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  after: After,
  now: number,
  holding: Readonly<Holding>,
): Promise<Withdrawn> {
  const { db } = ports;
  if (after === "absent" && !(await db.$count(items, eq(items.id, itemId)))) return "withdrawn";

  const refetch = after === "absent" ? [] : refetchWrites(db, itemId, after.address, now);
  const departure = departingOverview(db, itemId, sql`null`);
  const writes = [
    ...departure,
    ...derivedWrites(db, itemId, now),
    ...contentWrites(db, itemId),
    clearedItem(db, itemId, after),
    ...itemTextReplaced(db, eq(items.id, itemId), after === "absent" ? "post-gone" : "other-text"),
    ...refetch,
  ] as const;
  const guards = after === "absent" ? [] : [unmoved(db, itemId, after.revision)];
  const written = await batchedUnlessHeld(
    db,
    [...itemFileReads(db, itemId), ...guards, ...writes] as const,
    holding,
    countedWithdrawal(db, itemId, after),
  );

  if (written === "held") return "held";

  const [copies, texts, images, ...rest] = written;
  const results = rest.slice(guards.length);

  await enqueueRows(ports, [
    ...departedJobRows(results, departure),
    ...openedRows(results, writes.length - 1, refetch.length === 0 ? 0 : 1),
  ]);
  await deletedFilesQuietly(ports, itemId, keysRead(copies, texts, images));

  return "withdrawn";
}
