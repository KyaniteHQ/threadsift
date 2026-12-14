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
  quotingItemsOf,
  repliesOf,
  rootItemsOf,
  storedNow,
} from "./x-check-locate.ts";
import type { Sought } from "./x-check-locate.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { batchedUnlessHeld, droppedReplies } from "./x-reply-withdraw.ts";
import type { Withdrawal } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "deferred" }
  | { readonly kind: "held" };

type Settled = Exclude<Withdrawal, { readonly kind: "held" }>;

const REFRESH_BATCH_ITEMS = 20;

const CLASSIFY_ATTEMPTS = 3;

async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: (value: Value) => Promise<Withdrawal>,
  done: ReadonlyArray<Settled> = [],
): Promise<ReadonlyArray<Settled> | null> {
  const [first, ...rest] = values;

  if (first === undefined) return done;

  const unit = await each(first);

  return unit.kind === "held" ? null : inTurn(rest, each, [...done, unit]);
}

async function withdrawnItem(
  ports: Readonly<WithdrawPorts>,
  sought: Readonly<Sought>,
  now: number,
  attempts = CLASSIFY_ATTEMPTS,
): Promise<Withdrawal> {
  const { db } = ports;
  const { itemId, gone } = sought;
  const found = await storedNow(db, sought);

  if (found === null) return { kind: "skipped" };

  const written =
    found.after === "replies"
      ? await droppedReplies(db, itemId, { gone, stillStored: found.stillStored })
      : await withdrawnPost(ports, found, now);

  if (written.kind !== "skipped") return written;

  return attempts > 1 ? withdrawnItem(ports, sought, now, attempts - 1) : { kind: "deferred" };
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
): Promise<ReadonlyArray<Settled> | null> {
  return inTurn(batchesOf(itemIds, REFRESH_BATCH_ITEMS), (batch) =>
    refreshedBatch(ports, batch, now),
  );
}

interface Plan {
  readonly gone: ReadonlyArray<string>;
  readonly absent: ReadonlySet<number>;
  readonly withdrawn: ReadonlyArray<number>;
  readonly edited: ReadonlyArray<number>;
}

async function planned(
  db: Database,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
): Promise<Plan> {
  const gone = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const absent = new Set(await rootItemsOf(db, gone));
  const passages = [...(await quotingItemsOf(db, gone)), ...(await followingItemsOf(db, gone))];
  const replies = await repliesOf(db, gone);
  const withdrawn = new Set([...absent, ...passages, ...replies.map(({ itemId }) => itemId)]);
  const changed = new Set([
    ...(await rootItemsOf(db, edited)),
    ...(await repliesOf(db, edited)).map(({ itemId }) => itemId),
    ...(await quotingItemsOf(db, edited)),
    ...(await followingItemsOf(db, edited)),
  ]);

  return { gone, absent, withdrawn: [...withdrawn], edited: [...changed] };
}

function refetchedOrDeferred(unit: Settled | undefined): boolean {
  return unit?.kind === "deferred" || (unit?.kind === "applied" && unit.refreshed > 0);
}

function totalOf(units: ReadonlyArray<Settled>): Applied {
  if (units.some(({ kind }) => kind === "deferred")) return { kind: "deferred" };

  const committed = units.flatMap((unit) => (unit.kind === "applied" ? [unit] : []));

  return {
    kind: "applied",
    removed: committed.reduce((sum, { removed }) => sum + removed, 0),
    refreshed: committed.reduce((sum, { refreshed }) => sum + refreshed, 0),
  };
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const { gone, absent, withdrawn, edited } = await planned(db, results);
  const withdrawals = await inTurn(withdrawn, (itemId) =>
    withdrawnItem(ports, { itemId, rootDeleted: absent.has(itemId), gone }, now),
  );

  if (withdrawals === null) return { kind: "held" };

  const left = new Set([
    ...absent,
    ...withdrawn.filter((_itemId, at) => refetchedOrDeferred(withdrawals[at])),
  ]);
  const refreshes = await refreshedItems(
    ports,
    edited.filter((itemId) => !left.has(itemId)),
    now,
  );

  if (refreshes === null) return { kind: "held" };

  if (withdrawals.some((unit) => unit.kind === "applied")) await removedRetiredQuietly(ports);

  return totalOf([...withdrawals, ...refreshes]);
}
