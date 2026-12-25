import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { enqueueRows, openedBy, openingItemJob } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items, xVerifications } from "../../../core/kernel/schema.ts";
import { emptiedItem, itemContentDropped } from "../../item/core/item-withdrawal.ts";
import { itemMediaDropped } from "../../media/core/media-removal.ts";
import { itemThreadDropped } from "../../thread/core/thread-removal.ts";
import { departingOverview } from "../../wiki/core/topic-departure.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";
import { awaitsWithdrawal, batchedUnlessHeld, unmoved } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly, itemFileReads, keysRead } from "./x-withdraw-files.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

type After =
  | "absent"
  | { readonly kind: "refresh"; readonly address: string; readonly revision: number };

export function postDataDropped(
  db: Database,
  itemId: number,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...derivedWrites(db, itemId, now),
    ...closeItemJobs(db, sql`${itemId}`),
    ...itemContentDropped(db, itemId),
    ...itemThreadDropped(db, itemId),
    itemMediaDropped(db, itemId),
    db.delete(xVerifications).where(eq(xVerifications.itemId, itemId)),
  ];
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

  const refetch =
    after === "absent"
      ? []
      : [
          openingItemJob(db, {
            kind: "fetch",
            address: after.address,
            now,
            where: eq(items.id, itemId),
          }),
        ];
  const departure = departingOverview(db, itemId, sql`null`);
  const files = itemFileReads(db, itemId);
  const guards = after === "absent" ? [] : [unmoved(db, itemId, after.revision)];
  const writes = [
    ...files,
    ...guards,
    ...departure.writes,
    ...postDataDropped(db, itemId, now),
    ...emptiedItem(db, itemId, after === "absent" ? "absent" : "refetch"),
    ...refetch,
  ] as const;
  const written = await batchedUnlessHeld(
    db,
    writes,
    holding,
    countedWithdrawal(db, itemId, after),
  );

  if (written === "held") return "held";

  const [copies, texts, images] = written;
  const resultOf = resultsOf(writes, written);

  await enqueueRows(ports, [...departure.opened(resultOf), ...openedBy(refetch, resultOf)]);
  await deletedFilesQuietly(ports, itemId, keysRead(copies, texts, images));

  return "withdrawn";
}
