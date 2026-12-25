import { sql } from "drizzle-orm";

import { spellingOf } from "../../../core/contract/link-place.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import { batchesOf } from "../../../core/kernel/batches.ts";
import { enqueueRows, openedBy, openingItemJob } from "../../../core/kernel/job-rows.ts";
import { items } from "../../../core/kernel/schema.ts";
import { clearedForRefetch } from "../../item/core/fetch-result.ts";
import { unrefreshed, unrefreshedItemsOf } from "./x-check-locate.ts";
import type { Holding } from "./x-check-state.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { batchedUnlessHeld, inTurn } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

const REFRESH_BATCH_ITEMS = 20;

async function refreshedBatch(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  holding: Readonly<Holding>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  const { db } = ports;
  const listed = sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`;
  const stillUnrefreshed = (itemId: number) =>
    sql`${items.id} = ${itemId} and ${unrefreshed(downloadedAt)}`;
  const rows = await db
    .select({
      itemId: items.id,
      normalizedUrl: items.normalizedUrl,
      originalUrl: items.originalUrl,
    })
    .from(items)
    .where(listed);
  const refreshes = rows.map((row) => ({
    cleared: clearedForRefetch(db, stillUnrefreshed(row.itemId)),
    opening: openingItemJob(db, {
      kind: "fetch",
      address: spellingOf(row),
      now,
      where: stillUnrefreshed(row.itemId),
    }),
  }));
  const writes = refreshes.flatMap(({ cleared, opening }) => [...cleared, opening]);
  const results = await batchedUnlessHeld(db, writes, holding, {
    removed: 0,
    refreshed: db.$count(items, sql`${listed} and ${unrefreshed(downloadedAt)}`),
  });

  if (results === "held") return "held";

  await enqueueRows(
    ports,
    openedBy(
      refreshes.map(({ opening }) => opening),
      resultsOf(writes, results),
    ),
  );

  return "withdrawn";
}

export async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  holding: Readonly<Holding>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  const pending = await unrefreshedItemsOf(ports.db, itemIds, downloadedAt);

  return inTurn(batchesOf(pending, REFRESH_BATCH_ITEMS), (ids) =>
    refreshedBatch(ports, ids, now, holding, downloadedAt),
  );
}
