import { eq, sql } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import {
  heldBatch,
  isClosed,
  restoreHoldsLibrary,
  whileOpen,
} from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { followingItemsOf, quotingItemsOf, repliesOf, rootItemsOf } from "./x-check-locate.ts";
import { refreshAdvance } from "./x-check-state.ts";
import type { RefreshPosition } from "./x-check-state.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { droppedReplies } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "held" }
  | { readonly kind: "superseded" };

const REFRESH_BATCH_ITEMS = 20;

type Step = Withdrawn | "superseded";

type Turn<Value> = (value: Value) => Promise<Step>;

async function inTurn<Value>(values: ReadonlyArray<Value>, each: Turn<Value>): Promise<Step> {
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
  advance: Readonly<ReturnType<typeof refreshAdvance>>,
  now: number,
): Promise<Step> {
  const { db } = ports;
  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);
  const writes = rows.flatMap((row) => [
    reopenedFetch(db, eq(items.id, row.itemId), null),
    openingJob(db, {
      kind: "fetch",
      address: row.originalUrl,
      normalizedUrl: row.normalizedUrl,
      now,
    }),
  ]);
  const results = await whileOpen(() => heldBatch(db, [...writes, advance.write], advance.unmoved));

  if (results === null) return "superseded";

  if (isClosed(results)) return "held";

  await enqueueRows(
    ports,
    rows.flatMap((_row, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return "withdrawn";
}

async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  position: Readonly<RefreshPosition>,
  now: number,
): Promise<Step> {
  const group = itemIds.slice(0, REFRESH_BATCH_ITEMS);
  const through = group.at(-1);

  if (through === undefined) return "withdrawn";

  const head = await refreshedBatch(ports, group, refreshAdvance(ports.db, position, through), now);

  return head === "withdrawn"
    ? refreshedItems(ports, itemIds.slice(REFRESH_BATCH_ITEMS), { ...position, through }, now)
    : head;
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
    edited: [...changed].filter((itemId) => !handled.has(itemId)).toSorted((a, b) => a - b),
    removed: absent.size + passages.size + dropped.reduce((sum, [, ids]) => sum + ids.length, 0),
  };
}

export async function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  position: Readonly<RefreshPosition>,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const plan = await planned(db, results);
  const unopened = plan.edited.filter((itemId) => itemId > (position.through ?? 0));
  const phases = [
    () => inTurn(plan.absent, (itemId) => withdrawnPost(ports, itemId, "absent", now)),
    () => inTurn(plan.refetched, (itemId) => withdrawnPost(ports, itemId, "refresh", now)),
    () => inTurn(plan.dropped, ([itemId, ids]) => droppedReplies(db, itemId, ids)),
    () => refreshedItems(ports, unopened, position, now),
  ];
  const step = await inTurn(phases, (phase) => phase());

  if (step === "held") return { kind: "held" };

  if (plan.absent.length + plan.refetched.length > 0) await removedRetiredQuietly(ports);

  if (step === "superseded") return { kind: "superseded" };

  return {
    kind: "applied",
    removed: plan.removed,
    refreshed: plan.edited.length + plan.refetched.length,
  };
}
