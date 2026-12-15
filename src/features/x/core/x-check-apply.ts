import { sql } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, opening } from "../../../core/kernel/job-rows.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import type { CheckLease } from "./x-check-lease.ts";
import {
  followingItemsOf,
  quotingItemsOf,
  repliesOf,
  rootItemsOf,
  unrefreshed,
  unrefreshedItemsOf,
} from "./x-check-locate.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { batchedUnlessHeld, droppedReplies } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "held" };

const REFRESH_BATCH_ITEMS = 20;

type Turn<Value> = (value: Value) => Promise<Withdrawn>;

async function inTurn<Value>(values: ReadonlyArray<Value>, each: Turn<Value>): Promise<Withdrawn> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  return (await each(first)) === "held" ? "held" : inTurn(rest, each);
}

function idsOf(
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  action: string,
): ReadonlyArray<string> {
  return [...new Set(results.flatMap((result) => (result.action === action ? [result.id] : [])))];
}

async function refreshedBatch(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  lease: Readonly<CheckLease>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  const { db } = ports;
  const stillUnrefreshed = (itemId: number) =>
    sql`${items.id} = ${itemId} and ${unrefreshed(downloadedAt)}`;
  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
    })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);
  const results = await batchedUnlessHeld(
    db,
    rows.flatMap((row) => [
      reopenedFetch(db, stillUnrefreshed(row.itemId), null),
      opening(db, {
        kind: "fetch",
        address: row.originalUrl,
        now,
        where: stillUnrefreshed(row.itemId),
      }),
    ]),
    lease,
  );

  if (results === "held") return "held";

  await enqueueRows(
    ports,
    rows.flatMap((_row, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return "withdrawn";
}

async function refreshedGroups(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  lease: Readonly<CheckLease>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  if (itemIds.length === 0) return "withdrawn";

  const head = await refreshedBatch(
    ports,
    itemIds.slice(0, REFRESH_BATCH_ITEMS),
    now,
    lease,
    downloadedAt,
  );

  return head === "held"
    ? head
    : refreshedGroups(ports, itemIds.slice(REFRESH_BATCH_ITEMS), now, lease, downloadedAt);
}

async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
  lease: Readonly<CheckLease>,
  downloadedAt: number | null,
): Promise<Withdrawn> {
  const pending = await unrefreshedItemsOf(ports.db, itemIds, downloadedAt);

  return refreshedGroups(ports, pending, now, lease, downloadedAt);
}

function repliesByItem(
  replies: ReadonlyArray<{ readonly itemId: number; readonly id: string }>,
): ReadonlyArray<readonly [number, ReadonlyArray<string>]> {
  const grouped = Map.groupBy(replies, ({ itemId }) => itemId);

  return [...grouped].map(([itemId, rows]) => [itemId, rows.map(({ id }) => id)] as const);
}

interface Plan {
  readonly absent: ReadonlyArray<number>;
  readonly refetched: ReadonlyArray<number>;
  readonly dropped: ReadonlyArray<readonly [number, ReadonlyArray<string>]>;
  readonly edited: ReadonlyArray<number>;
  readonly removed: number;
}

async function planned(
  db: Database,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
): Promise<Plan> {
  const deleted = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const absent = new Set(await rootItemsOf(db, deleted));
  const replies = (await repliesOf(db, deleted)).filter(({ itemId }) => !absent.has(itemId));
  const passages = new Set([
    ...(await quotingItemsOf(db, deleted)),
    ...(await followingItemsOf(db, deleted)),
    ...replies.filter(({ kept }) => kept).map(({ itemId }) => itemId),
  ]);
  const handled = new Set([...absent, ...passages]);
  const dropped = repliesByItem(replies.filter(({ itemId }) => !handled.has(itemId)));
  const changed = new Set([
    ...(await rootItemsOf(db, edited)),
    ...(await repliesOf(db, edited)).map(({ itemId }) => itemId),
    ...(await quotingItemsOf(db, edited)),
    ...(await followingItemsOf(db, edited)),
  ]);

  return {
    absent: [...absent],
    refetched: [...passages].filter((itemId) => !absent.has(itemId)),
    dropped,
    edited: [...changed].filter((itemId) => !handled.has(itemId)),
    removed: absent.size + passages.size + dropped.reduce((sum, [, ids]) => sum + ids.length, 0),
  };
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  lease: Readonly<CheckLease>,
  downloadedAt: number | null,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const plan = await planned(db, results);
  const phases = [
    () => inTurn(plan.absent, (itemId) => withdrawnPost(ports, itemId, "absent", now, lease)),
    () => inTurn(plan.refetched, (itemId) => withdrawnPost(ports, itemId, "refresh", now, lease)),
    () => inTurn(plan.dropped, ([itemId, ids]) => droppedReplies(db, itemId, ids, lease)),
    () => refreshedItems(ports, plan.edited, now, lease, downloadedAt),
  ];

  if ((await inTurn(phases, (phase) => phase())) === "held") return { kind: "held" };

  if (plan.absent.length + plan.refetched.length > 0) await removedRetiredQuietly(ports);

  return {
    kind: "applied",
    removed: plan.removed,
    refreshed: plan.edited.length + plan.refetched.length,
  };
}
