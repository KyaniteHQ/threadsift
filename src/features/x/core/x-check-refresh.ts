import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { spellingOf } from "../../../core/contract/link-place.ts";
import { hasOlderDigest } from "../../../core/digest-state/digest-stored.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { batchesOf } from "../../../core/kernel/batches.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { eachOf } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { itemFetchedAgain } from "../../item/core/fetch-result.ts";
import { unrefreshed, unrefreshedItemsOf } from "./x-check-locate.ts";
import type { Holding } from "./x-check-state.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { committedUnlessHeld, inTurn } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

const REFRESH_BATCH_ITEMS = 20;

async function refreshedBatch(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  holding: Readonly<Holding>,
  due: SQL,
): Promise<Withdrawn> {
  const { db } = ports;
  const listed = among(items.id, itemIds);
  const rows = await db
    .select({
      itemId: items.id,
      normalizedUrl: items.normalizedUrl,
      originalUrl: items.originalUrl,
    })
    .from(items)
    .where(listed);
  const refreshes = rows.map((row) =>
    itemFetchedAgain(db, row.itemId, {
      address: spellingOf(row),
      now,
      onlyIf: due,
    }),
  );
  const committed = await committedUnlessHeld(db, { refreshed: eachOf(refreshes) }, holding, {
    removed: 0,
    refreshed: db.$count(items, sql`${listed} and ${due}`),
  });

  if (committed === "held") return "held";

  await enqueueRows(ports, committed.refreshed.flat());

  return "withdrawn";
}

export async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  { itemIds, digested }: Readonly<{ itemIds: ReadonlyArray<number>; digested: boolean }>,
  now: number,
  holding: Readonly<Holding>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  const due = digested
    ? sql`(${unrefreshed(downloadedAt)}) and ${hasOlderDigest(items.id)}`
    : unrefreshed(downloadedAt);
  const pending = await unrefreshedItemsOf(ports.db, itemIds, due);

  return inTurn(batchesOf(pending, REFRESH_BATCH_ITEMS), (ids) =>
    refreshedBatch(ports, ids, now, holding, due),
  );
}
