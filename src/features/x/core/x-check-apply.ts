import { and, eq, sql } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items, threadComments } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import {
  followingItemsOf,
  quotingItemsOf,
  repliesOf,
  rootItemsOf,
  storesAny,
} from "./x-check-locate.ts";
import type { Stored } from "./x-check-locate.ts";
import { countedRun } from "./x-check-state.ts";
import type { Fence } from "./x-check-state.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import {
  batchedUnlessStopped,
  droppedReplies,
  droppedRows,
  isStopped,
} from "./x-reply-withdraw.ts";
import type { Stopped, Withdrawn } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied =
  | {
      readonly kind: "applied";
      readonly removed: number;
      readonly refreshed: number;
      readonly edited: number;
    }
  | { readonly kind: "held" }
  | { readonly kind: "superseded" };

const REFRESH_BATCH_ITEMS = 20;

type Turn<Value> = (value: Value) => Promise<Withdrawn>;

async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: Turn<Value>,
): Promise<"withdrawn" | Stopped> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  const step = await each(first);

  return isStopped(step) ? step : inTurn(rest, each);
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
): Promise<Withdrawn> {
  const { db } = ports;
  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);
  const results = await batchedUnlessStopped(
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
    { fence: null },
  );

  if (!Array.isArray(results)) return results;

  await enqueueRows(
    ports,
    rows.flatMap((_row, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return "withdrawn";
}

async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  now: number,
): Promise<"withdrawn" | Stopped> {
  if (itemIds.length === 0) return "withdrawn";

  const head = await refreshedBatch(ports, itemIds.slice(0, REFRESH_BATCH_ITEMS), now);

  return isStopped(head) ? head : refreshedItems(ports, itemIds.slice(REFRESH_BATCH_ITEMS), now);
}

function idsByItem(
  stored: ReadonlyArray<Stored>,
): ReadonlyArray<readonly [number, ReadonlyArray<string>]> {
  const grouped = Map.groupBy(stored, ({ itemId }) => itemId);

  return [...grouped].map(([itemId, rows]) => [itemId, rows.map(({ id }) => id)] as const);
}

interface Passage {
  readonly itemId: number;
  readonly ids: ReadonlyArray<string>;
  readonly replyIds: ReadonlyArray<string>;
  readonly rootEdited: boolean;
}

interface Plan {
  readonly absent: ReadonlyArray<number>;
  readonly refetched: ReadonlyArray<Passage>;
  readonly dropped: ReadonlyArray<readonly [number, ReadonlyArray<string>]>;
  readonly changed: ReadonlyArray<number>;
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
  const quoted = [...(await quotingItemsOf(db, deleted)), ...(await followingItemsOf(db, deleted))];
  const passages = idsByItem([
    ...quoted.filter(({ itemId }) => !absent.has(itemId)),
    ...replies.filter(({ kept }) => kept),
  ]);
  const replyIds = new Map(idsByItem(replies));
  const handled = new Set([...absent, ...passages.map(([itemId]) => itemId)]);
  const dropped = idsByItem(replies.filter(({ itemId }) => !handled.has(itemId)));
  const rootEdited = new Set(await rootItemsOf(db, edited));
  const changed = new Set([
    ...rootEdited,
    ...[
      ...(await repliesOf(db, edited)),
      ...(await quotingItemsOf(db, edited)),
      ...(await followingItemsOf(db, edited)),
    ].map(({ itemId }) => itemId),
  ]);

  return {
    absent: [...absent],
    refetched: passages.map(([itemId, ids]) => ({
      itemId,
      ids,
      replyIds: replyIds.get(itemId) ?? [],
      rootEdited: rootEdited.has(itemId),
    })),
    dropped,
    changed: [...changed].filter((itemId) => !absent.has(itemId)),
    removed: absent.size + passages.length + dropped.reduce((sum, [, ids]) => sum + ids.length, 0),
  };
}

interface Applying {
  readonly fence: Readonly<Fence> | null;
  readonly now: number;
}

function countedDrop(
  { db }: Readonly<WithdrawPorts>,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  { fence }: Readonly<Applying>,
): Promise<Withdrawn> {
  const removed = db.$count(threadComments, droppedRows(itemId, replyIds));

  return droppedReplies(db, itemId, replyIds, {
    fence,
    counted: countedRun(db, fence, { removed, refreshed: 0 }),
  });
}

interface Skipped {
  readonly itemId: number;
  readonly dropped: number;
}

async function passageTurn(
  ports: Readonly<WithdrawPorts>,
  { itemId, ids, replyIds, rootEdited }: Readonly<Passage>,
  applying: Readonly<Applying>,
  skip: (skipped: Readonly<Skipped>) => void,
): Promise<Withdrawn> {
  const { db } = ports;
  const step = await withdrawnPost(ports, itemId, "refresh", applying.now, {
    fence: applying.fence,
    stored: storesAny(db, itemId, ids),
    counted: countedRun(db, applying.fence, { removed: sql`1`, refreshed: rootEdited ? 0 : 1 }),
  });

  if (step !== "skipped") return step;

  const replies = await repliesOf(db, replyIds);
  const held = replies.filter((reply) => reply.itemId === itemId).map(({ id }) => id);

  skip({ itemId, dropped: held.length });

  return held.length === 0 ? step : countedDrop(ports, itemId, held, applying);
}

function withdrawals(
  ports: Readonly<WithdrawPorts>,
  plan: Readonly<Plan>,
  applying: Readonly<Applying>,
  skip: (skipped: Readonly<Skipped>) => void,
) {
  const { db } = ports;
  const absent = (itemId: number) => {
    const present = and(eq(items.id, itemId), sql`${items.xNote} is not 'x-post-absent'`);
    const removed = db.$count(items, present);

    return withdrawnPost(ports, itemId, "absent", applying.now, {
      fence: applying.fence,
      counted: countedRun(db, applying.fence, { removed, refreshed: 0 }),
    });
  };

  return [
    () => inTurn(plan.absent, absent),
    () => inTurn(plan.refetched, (passage) => passageTurn(ports, passage, applying, skip)),
    () => inTurn(plan.dropped, ([itemId, ids]) => countedDrop(ports, itemId, ids, applying)),
  ];
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  fence: Readonly<Fence> | null,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const plan = await planned(db, results);
  const skipped: Array<Skipped> = [];
  const phases = withdrawals(ports, plan, { fence, now }, (miss) => {
    skipped.push(miss);
  });
  const step = await inTurn(phases, (phase) => phase());

  if (step !== "withdrawn") return { kind: step };

  const missed = new Set(skipped.map(({ itemId }) => itemId));
  const refetched = plan.refetched.filter(({ itemId }) => !missed.has(itemId));
  const withdrawn = new Set(refetched.map(({ itemId }) => itemId));
  const edited = plan.changed.filter((itemId) => !withdrawn.has(itemId));
  const refreshed = await refreshedItems(ports, edited, now);

  if (refreshed !== "withdrawn") return { kind: refreshed };

  if (plan.absent.length + refetched.length > 0) await removedRetiredQuietly(ports);

  return {
    kind: "applied",
    removed: skipped.reduce((sum, { dropped }) => sum + dropped, plan.removed - skipped.length),
    refreshed: edited.length + refetched.length,
    edited: edited.length + refetched.filter(({ rootEdited }) => rootEdited).length,
  };
}
