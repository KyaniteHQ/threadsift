import { eq, sql } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import { batchesOf } from "../../../core/kernel/batches.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import {
  followingItemsOf,
  postsStored,
  quotingItemsOf,
  repliesOf,
  rootItemsOf,
  rootUnwithdrawn,
} from "./x-check-locate.ts";
import type { NamedPost } from "./x-check-locate.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { batchedUnlessHeld, droppedReplies } from "./x-reply-withdraw.ts";
import type { Withdrawal } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied = Exclude<Withdrawal, { readonly kind: "skipped" }>;

type Committed = Extract<Withdrawal, { readonly kind: "applied" }>;

const REFRESH_BATCH_ITEMS = 20;

const NOTHING: Committed = { kind: "applied", removed: 0, refreshed: 0 };

type Turn<Value> = (value: Value) => Promise<Withdrawal>;

async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: Turn<Value>,
  sum: Committed = NOTHING,
): Promise<Applied> {
  const [first, ...rest] = values;

  if (first === undefined) return sum;

  const unit = await each(first);

  if (unit.kind === "held") return unit;

  if (unit.kind === "skipped") return inTurn(rest, each, sum);

  return inTurn(rest, each, {
    kind: "applied",
    removed: sum.removed + unit.removed,
    refreshed: sum.refreshed + unit.refreshed,
  });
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
): Promise<Withdrawal> {
  const { db } = ports;
  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);
  const results = await batchedUnlessHeld(
    db,
    rows.flatMap((row) => [
      reopenedFetch(db, eq(items.id, row.itemId), null),
      openingJob(db, {
        kind: "fetch",
        address: row.originalUrl,
        normalizedUrl: row.normalizedUrl,
        now,
      }),
    ]),
  );

  if (results === "held" || results === "skipped") return { kind: results };

  await enqueueRows(
    ports,
    rows.flatMap((_row, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return { kind: "applied", removed: 0, refreshed: itemIds.length };
}

function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
): Promise<Applied> {
  return inTurn(batchesOf(itemIds, REFRESH_BATCH_ITEMS), (batch) =>
    refreshedBatch(ports, batch, now),
  );
}

function idsByItem(
  posts: ReadonlyArray<NamedPost>,
): ReadonlyArray<readonly [number, ReadonlyArray<string>]> {
  const grouped = Map.groupBy(posts, ({ itemId }) => itemId);

  return [...grouped].map(([itemId, rows]) => [itemId, rows.map(({ id }) => id)] as const);
}

interface Plan {
  readonly absent: ReadonlyArray<number>;
  readonly refetched: ReadonlyArray<readonly [number, ReadonlyArray<string>]>;
  readonly dropped: ReadonlyArray<readonly [number, ReadonlyArray<string>]>;
  readonly edited: ReadonlyArray<number>;
}

async function planned(
  db: Database,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
): Promise<Plan> {
  const deleted = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const absent = new Set(await rootItemsOf(db, deleted));
  const replies = (await repliesOf(db, deleted)).filter(({ itemId }) => !absent.has(itemId));
  const attributed = [
    ...(await quotingItemsOf(db, deleted)),
    ...(await followingItemsOf(db, deleted)),
  ];
  const passages = new Set(
    [...attributed, ...replies.filter(({ kept }) => kept)].map(({ itemId }) => itemId),
  );
  const handled = new Set([...absent, ...passages]);
  const refetched = [...attributed, ...replies].filter(
    ({ itemId }) => passages.has(itemId) && !absent.has(itemId),
  );
  const changed = new Set([
    ...(await rootItemsOf(db, edited)),
    ...[
      ...(await repliesOf(db, edited)),
      ...(await quotingItemsOf(db, edited)),
      ...(await followingItemsOf(db, edited)),
    ].map(({ itemId }) => itemId),
  ]);

  return {
    absent: [...absent],
    refetched: idsByItem(refetched),
    dropped: idsByItem(replies.filter(({ itemId }) => !handled.has(itemId))),
    edited: [...changed].filter((itemId) => !handled.has(itemId)),
  };
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const plan = await planned(db, results);
  const phases = [
    () =>
      inTurn(plan.absent, (itemId) =>
        withdrawnPost(
          ports,
          { itemId, after: "absent", stillStored: rootUnwithdrawn(db, itemId) },
          now,
        ),
      ),
    () =>
      inTurn(plan.refetched, ([itemId, ids]) =>
        withdrawnPost(
          ports,
          { itemId, after: "refresh", stillStored: postsStored(db, itemId, ids) },
          now,
        ),
      ),
    () => inTurn(plan.dropped, ([itemId, ids]) => droppedReplies(db, itemId, ids)),
    () => refreshedItems(ports, plan.edited, now),
  ];
  const applied = await inTurn(phases, (phase) => phase());

  if (applied.kind === "held") return applied;

  if (plan.absent.length + plan.refetched.length > 0) await removedRetiredQuietly(ports);

  return applied;
}
