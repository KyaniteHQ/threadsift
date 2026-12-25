import { sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { ResultOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digestAfterFetch } from "../../../core/kernel/digest-opening.ts";
import { redigestedItem } from "../../item/core/item-withdrawal.ts";
import type { Redigested } from "../../item/core/item-withdrawal.ts";
import { latestThreadMoved } from "../../thread/core/thread-removal.ts";
import { departingOverview } from "../../wiki/core/topic-departure.ts";
import { derivedWrites } from "./x-derived-withdraw.ts";

export function redigestWrites(
  db: Database,
  itemId: number,
  { generation, now, ...replaced }: Readonly<Redigested & { now: number }>,
) {
  const departure = departingOverview(db, itemId, sql`null`);
  const digest = digestAfterFetch(db, { itemId, unchanged: false });
  const next = generation + 1;
  const writes: ReadonlyArray<BatchItem<"sqlite">> = [
    ...departure.writes,
    ...derivedWrites(db, itemId, now),
    ...latestThreadMoved(db, itemId, next),
    ...redigestedItem(db, itemId, { ...replaced, generation: next }),
    ...digest.writes,
  ];

  return {
    writes,
    opened: (resultOf: ResultOf) => [...departure.opened(resultOf), ...digest.opened(resultOf)],
  };
}
