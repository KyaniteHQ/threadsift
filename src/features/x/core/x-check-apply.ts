import { and, eq, gt, inArray, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import {
  heldBatch,
  isClosed,
  restoreHoldsLibrary,
  whileOpen,
} from "../../../core/kernel/restore-hold.ts";
import { items, jobs } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { followingItemsOf, quotingItemsOf, repliesOf, rootItemsOf } from "./x-check-locate.ts";
import { refreshMark } from "./x-check-state.ts";
import type { Fence } from "./x-check-state.ts";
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

interface Refetch {
  readonly itemId: number;
  readonly originalUrl: string;
  readonly normalizedUrl: string;
}

function fetchesSince(db: Database, mark: number, ofItems: SQL) {
  return db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(ofItems, eq(jobs.kind, "fetch"), gt(jobs.id, mark)));
}

async function refreshedBatch(
  ports: Readonly<WithdrawPorts>,
  group: ReadonlyArray<Readonly<Refetch>>,
  mark: number,
  now: number,
): Promise<Step> {
  const { db } = ports;
  const writes = group.flatMap((row) => [
    reopenedFetch(db, eq(items.id, row.itemId), null),
    openingJob(db, {
      kind: "fetch",
      address: row.originalUrl,
      normalizedUrl: row.normalizedUrl,
      now,
    }),
  ]);
  const itemIds = group.map(({ itemId }) => itemId);
  const unfetched = notExists(fetchesSince(db, mark, inArray(jobs.itemId, itemIds)));
  const results = await whileOpen(() => heldBatch(db, writes, unfetched));

  if (results === null) return "superseded";

  if (isClosed(results)) return "held";

  await enqueueRows(
    ports,
    group.flatMap((_row, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return "withdrawn";
}

async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  mark: number | null,
  now: number,
): Promise<Step> {
  const { db } = ports;

  if (itemIds.length === 0) return "withdrawn";

  if (mark === null) return "superseded";

  const rows = await db
    .select({
      itemId: items.id,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(
      and(
        sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`,
        notExists(fetchesSince(db, mark, eq(jobs.itemId, items.id))),
      ),
    );
  const groups = Array.from({ length: Math.ceil(rows.length / REFRESH_BATCH_ITEMS) }, (_, index) =>
    rows.slice(index * REFRESH_BATCH_ITEMS, (index + 1) * REFRESH_BATCH_ITEMS),
  );

  return inTurn(groups, (group) => refreshedBatch(ports, group, mark, now));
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
  fence: Readonly<Fence>,
): Promise<Applied> {
  const { db } = ports;

  if (await restoreHoldsLibrary(db)) return { kind: "held" };

  const plan = await planned(db, results);
  const rehydrates = results.some(({ action }) => action === "rehydrate");
  const mark = rehydrates ? await refreshMark(db, fence) : null;
  const phases = [
    () => inTurn(plan.absent, (itemId) => withdrawnPost(ports, itemId, "absent", now)),
    () => inTurn(plan.refetched, (itemId) => withdrawnPost(ports, itemId, "refresh", now)),
    () => inTurn(plan.dropped, ([itemId, ids]) => droppedReplies(db, itemId, ids)),
    () => refreshedItems(ports, plan.edited, mark, now),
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
