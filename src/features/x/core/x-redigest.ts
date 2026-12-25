import { sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { digestAfterFetch } from "../../../core/kernel/digest-opening.ts";
import { openedRows } from "../../../core/kernel/job-rows.ts";
import { redigestedItem } from "../../item/core/item-withdrawal.ts";
import type { Redigested } from "../../item/core/item-withdrawal.ts";
import { latestThreadMoved } from "../../thread/core/thread-removal.ts";
import { departedJobRows, departingOverview } from "../../wiki/core/topic-departure.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";

const DIGEST_OPENING = 1;

export function redigestWrites(
  db: Database,
  itemId: number,
  { generation, now, ...replaced }: Readonly<Redigested & { now: number }>,
) {
  const departure = departingOverview(db, itemId, sql`null`);
  const digest = digestAfterFetch(db, { itemId, unchanged: false });
  const next = generation + 1;
  const writes: ReadonlyArray<BatchItem<"sqlite">> = [
    ...departure,
    ...derivedWrites(db, itemId, now),
    ...latestThreadMoved(db, itemId, next),
    ...redigestedItem(db, itemId, { ...replaced, generation: next }),
    ...digest,
  ];

  return {
    writes,
    opened: (results: ReadonlyArray<unknown>) => [
      ...departedJobRows(results, departure),
      ...openedRows(results, writes.length - digest.length + DIGEST_OPENING, 1),
    ],
  };
}
