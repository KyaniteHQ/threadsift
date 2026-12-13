import { eq, sql } from "drizzle-orm";

import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows, openedRows, openingJob } from "../../../core/kernel/job-rows.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { WITHDRAWAL_QUERIES } from "./x-check-budget.ts";
import type { Budget } from "./x-check-budget.ts";
import {
  followingItemsOf,
  lookupQueries,
  quotingItemsOf,
  repliesOf,
  rootItemsOf,
} from "./x-check-locate.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { droppedReplies, plannedBatch } from "./x-reply-withdraw.ts";
import type { Ledger, Revision, Withdrawn } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Stepped =
  | { readonly kind: "held" }
  | { readonly kind: "stepped"; readonly rest: number };

type Unrevised =
  | { readonly kind: "absent" | "refetched"; readonly itemId: number }
  | { readonly kind: "dropped"; readonly itemId: number; readonly ids: ReadonlyArray<string> };

type Withdrawal = Unrevised & Revision;

interface Draft {
  readonly withdrawals: ReadonlyArray<Unrevised>;
  readonly edited: ReadonlyArray<number>;
}

export interface Plan {
  readonly withdrawals: ReadonlyArray<Withdrawal>;
  readonly edited: ReadonlyArray<Revision>;
}

const REFRESH_BATCH_ITEMS = 20;

const REFRESH_BATCH_QUERIES = 2;

const HOLD_READ = 1;

const REVISION_READ = 1;

const CLEANUP_BATCH = 1;

function idsOf(
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  action: string,
): ReadonlyArray<string> {
  return [...new Set(results.flatMap((result) => (result.action === action ? [result.id] : [])))];
}

function droppedOf(
  replies: ReadonlyArray<{ readonly itemId: number; readonly id: string }>,
): ReadonlyArray<Unrevised> {
  const grouped = Map.groupBy(replies, ({ itemId }) => itemId);

  return [...grouped].map(([itemId, rows]) => ({
    kind: "dropped",
    itemId,
    ids: rows.map(({ id }) => id),
  }));
}

async function planned(
  db: Database,
  deleted: ReadonlyArray<string>,
  edited: ReadonlyArray<string>,
): Promise<Draft> {
  const absent = new Set(await rootItemsOf(db, deleted));
  const replies = (await repliesOf(db, deleted)).filter(({ itemId }) => !absent.has(itemId));
  const passages = new Set([
    ...(await quotingItemsOf(db, deleted)),
    ...(await followingItemsOf(db, deleted)),
    ...replies.filter(({ kept }) => kept).map(({ itemId }) => itemId),
  ]);
  const handled = new Set([...absent, ...passages]);
  const changed = new Set([
    ...(await rootItemsOf(db, edited)),
    ...(await repliesOf(db, edited)).map(({ itemId }) => itemId),
    ...(await quotingItemsOf(db, edited)),
    ...(await followingItemsOf(db, edited)),
  ]);

  return {
    withdrawals: [
      ...[...absent].map((itemId) => ({ kind: "absent", itemId }) as const),
      ...[...passages].flatMap((itemId) =>
        absent.has(itemId) ? [] : [{ kind: "refetched", itemId } as const],
      ),
      ...droppedOf(replies.filter(({ itemId }) => !handled.has(itemId))),
    ],
    edited: [...changed].filter((itemId) => !handled.has(itemId)).toSorted((a, b) => a - b),
  };
}

async function revised(db: Database, draft: Readonly<Draft>): Promise<Plan> {
  const itemIds = [...new Set([...draft.withdrawals.map(({ itemId }) => itemId), ...draft.edited])];
  const rows = await db
    .select({ itemId: items.id, generation: items.generation })
    .from(items)
    .where(sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`);
  const generations = new Map(rows.map(({ itemId, generation }) => [itemId, generation]));

  return {
    withdrawals: draft.withdrawals.flatMap((withdrawal) => {
      const generation = generations.get(withdrawal.itemId);

      return generation === undefined ? [] : [{ ...withdrawal, generation }];
    }),
    edited: draft.edited.flatMap((itemId) => {
      const generation = generations.get(itemId);

      return generation === undefined ? [] : [{ itemId, generation }];
    }),
  };
}

export async function plannedResults(
  db: Database,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  budget: Budget,
): Promise<Plan | null> {
  const deleted = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const queries = HOLD_READ + REVISION_READ + lookupQueries(deleted) + lookupQueries(edited);

  if (!budget.spend(queries) || (await restoreHoldsLibrary(db))) return null;

  return revised(db, await planned(db, deleted, edited));
}

export async function deletedWithin(
  db: Database,
  ids: ReadonlyArray<string>,
  budget: Budget,
  room: (budget: Budget) => number,
): Promise<ReadonlyArray<string>> {
  if (ids.length === 0 || !budget.spend(lookupQueries(ids))) return [];

  const plan = await planned(db, ids, []);

  if (plan.withdrawals.length <= room(budget)) return ids;

  return ids.length === 1
    ? []
    : deletedWithin(db, ids.slice(0, Math.floor(ids.length / 2)), budget, room);
}

function atRevisions(revisions: ReadonlyArray<Revision>) {
  const pairs = JSON.stringify(revisions.map(({ itemId, generation }) => [itemId, generation]));

  return sql`(${items.id}, ${items.generation}) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(${pairs}))`;
}

async function refreshedBatch(
  ports: Readonly<WithdrawPorts>,
  ledger: Readonly<Ledger>,
  revisions: ReadonlyArray<Revision>,
  now: number,
): Promise<Withdrawn> {
  const { db } = ports;
  const rows = await db
    .select({
      itemId: items.id,
      generation: items.generation,
      originalUrl: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(atRevisions(revisions));
  const tally = ledger.tallied({
    refreshed: rows.length,
    cursor: String(revisions.at(-1)?.itemId),
  });
  const current = sql`(select count(*) from ${items} where ${atRevisions(rows)}) = ${rows.length}`;
  const results = await plannedBatch(db, ledger, current, [
    tally,
    ...rows.flatMap((row) => [
      reopenedFetch(db, eq(items.id, row.itemId), null),
      openingJob(db, {
        kind: "fetch",
        address: row.originalUrl,
        normalizedUrl: row.normalizedUrl,
        now,
      }),
    ]),
  ] as const);

  if (results === "held" || results === "superseded") return results;

  await enqueueRows(
    ports,
    rows.flatMap((_row, index) => openedRows(results, index * 2 + 2, 1)),
  );

  return "withdrawn";
}

export async function refreshedEdits(
  ports: Readonly<WithdrawPorts>,
  ledger: Readonly<Ledger>,
  edited: ReadonlyArray<Revision>,
  now: number,
  budget: Budget,
): Promise<Stepped> {
  if (edited.length === 0) return { kind: "stepped", rest: 0 };

  if (!budget.spend(REFRESH_BATCH_QUERIES)) return { kind: "stepped", rest: edited.length };

  const head = edited.slice(0, REFRESH_BATCH_ITEMS);
  const refreshed = await refreshedBatch(ports, ledger, head, now);

  if (refreshed === "held") return { kind: "held" };

  return refreshed === "superseded"
    ? { kind: "stepped", rest: edited.length }
    : refreshedEdits(ports, ledger, edited.slice(head.length), now, budget);
}

function withdrawn(
  ports: Readonly<WithdrawPorts>,
  ledger: Readonly<Ledger>,
  withdrawal: Readonly<Withdrawal>,
  now: number,
): Promise<Withdrawn> {
  if (withdrawal.kind === "dropped") {
    return droppedReplies(ports.db, ledger, withdrawal, withdrawal.ids);
  }

  const after = withdrawal.kind === "absent" ? "absent" : "refresh";

  return withdrawnPost(ports, ledger, withdrawal, after, now);
}

interface Turn {
  readonly ports: Readonly<WithdrawPorts>;
  readonly ledger: Readonly<Ledger>;
  readonly now: number;
  readonly budget: Budget;
  readonly reserve: number;
}

async function inTurn(
  turn: Readonly<Turn>,
  withdrawals: ReadonlyArray<Withdrawal>,
): Promise<Stepped> {
  const [first, ...rest] = withdrawals;
  const { budget, reserve } = turn;

  if (first === undefined) return { kind: "stepped", rest: 0 };

  if (budget.queries() - WITHDRAWAL_QUERIES < reserve || !budget.spend(WITHDRAWAL_QUERIES, 1)) {
    return { kind: "stepped", rest: withdrawals.length };
  }

  return (await withdrawn(turn.ports, turn.ledger, first, turn.now)) === "held"
    ? { kind: "held" }
    : inTurn(turn, rest);
}

export async function withdrawnPlan(
  ports: Readonly<WithdrawPorts>,
  ledger: Readonly<Ledger>,
  plan: Readonly<Plan>,
  now: number,
  budget: Budget,
  reserve: number,
): Promise<Stepped> {
  const turn = { ports, ledger, now, budget, reserve: reserve + CLEANUP_BATCH };
  const stepped = await inTurn(turn, plan.withdrawals);
  const done = plan.withdrawals.length - (stepped.kind === "stepped" ? stepped.rest : 0);
  const posts = plan.withdrawals.slice(0, done).some(({ kind }) => kind !== "dropped");

  if (posts && budget.spend(CLEANUP_BATCH)) {
    await removedRetiredQuietly(ports, () => budget.queries() - 1 >= reserve && budget.spend(1));
  }

  return stepped;
}
