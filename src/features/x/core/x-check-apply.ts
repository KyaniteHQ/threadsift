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
import { batchedUnlessStopped, droppedReplies, droppedRows } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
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

async function inTurn<Value>(values: ReadonlyArray<Value>, each: Turn<Value>): Promise<Withdrawn> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  const step = await each(first);

  return step === "withdrawn" ? inTurn(rest, each) : step;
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
): Promise<Withdrawn> {
  if (itemIds.length === 0) return "withdrawn";

  const head = await refreshedBatch(ports, itemIds.slice(0, REFRESH_BATCH_ITEMS), now);

  return head === "withdrawn"
    ? refreshedItems(ports, itemIds.slice(REFRESH_BATCH_ITEMS), now)
    : head;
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
  readonly rootEdited: boolean;
}

interface Plan {
  readonly absent: ReadonlyArray<number>;
  readonly refetched: ReadonlyArray<Passage>;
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
  const quoted = [...(await quotingItemsOf(db, deleted)), ...(await followingItemsOf(db, deleted))];
  const passages = new Set(
    [
      ...quoted.filter(({ itemId }) => !absent.has(itemId)),
      ...replies.filter(({ kept }) => kept),
    ].map(({ itemId }) => itemId),
  );
  const handled = new Set([...absent, ...passages]);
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
    refetched: idsByItem([...quoted, ...replies].filter(({ itemId }) => passages.has(itemId))).map(
      ([itemId, ids]) => ({ itemId, ids, rootEdited: rootEdited.has(itemId) }),
    ),
    dropped,
    edited: [...changed].filter((itemId) => !handled.has(itemId)),
    removed: absent.size + passages.size + dropped.reduce((sum, [, ids]) => sum + ids.length, 0),
  };
}

function withdrawals(
  ports: Readonly<WithdrawPorts>,
  plan: Readonly<Plan>,
  { fence, now }: Readonly<{ fence: Readonly<Fence> | null; now: number }>,
) {
  const { db } = ports;
  const absent = (itemId: number) => {
    const present = and(eq(items.id, itemId), sql`${items.xNote} is not 'x-post-absent'`);
    const removed = db.$count(items, present);

    return withdrawnPost(ports, itemId, "absent", now, {
      fence,
      counted: countedRun(db, fence, { removed, refreshed: 0 }),
    });
  };
  const refetched = ({ itemId, ids, rootEdited }: Readonly<Passage>) =>
    withdrawnPost(ports, itemId, "refresh", now, {
      fence,
      stored: storesAny(db, itemId, ids),
      counted: countedRun(db, fence, { removed: sql`1`, refreshed: rootEdited ? 0 : 1 }),
    });
  const dropped = ([itemId, ids]: Plan["dropped"][number]) => {
    const removed = db.$count(threadComments, droppedRows(itemId, ids));

    return droppedReplies(db, itemId, ids, {
      fence,
      counted: countedRun(db, fence, { removed, refreshed: 0 }),
    });
  };

  return [
    () => inTurn(plan.absent, absent),
    () => inTurn(plan.refetched, refetched),
    () => inTurn(plan.dropped, dropped),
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
  const phases = [
    ...withdrawals(ports, plan, { fence, now }),
    () => refreshedItems(ports, plan.edited, now),
  ];

  const step = await inTurn(phases, (phase) => phase());

  if (step !== "withdrawn") return { kind: step };

  if (plan.absent.length + plan.refetched.length > 0) await removedRetiredQuietly(ports);

  return {
    kind: "applied",
    removed: plan.removed,
    refreshed: plan.edited.length + plan.refetched.length,
    edited: plan.edited.length + plan.refetched.filter(({ rootEdited }) => rootEdited).length,
  };
}
