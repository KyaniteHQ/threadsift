import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { followingItemsOf, quotingItemsOf, repliesOf, rootItemsOf } from "./x-check-locate.ts";
import { inTurn, refreshTag, refreshedItems } from "./x-check-refresh.ts";
import type { Fence } from "./x-check-state.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { droppedReplies } from "./x-reply-withdraw.ts";
import { removedRetiredQuietly } from "./x-withdraw-files.ts";

export type Applied =
  | { readonly kind: "applied"; readonly removed: number; readonly refreshed: number }
  | { readonly kind: "held" }
  | { readonly kind: "superseded" };

function idsOf(
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  action: string,
): ReadonlyArray<string> {
  return [...new Set(results.flatMap((result) => (result.action === action ? [result.id] : [])))];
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
  const refetched = { tag: refreshTag(fence) };
  const phases = [
    () => inTurn(plan.absent, (itemId) => withdrawnPost(ports, itemId, "absent", now)),
    () => inTurn(plan.refetched, (itemId) => withdrawnPost(ports, itemId, refetched, now)),
    () => inTurn(plan.dropped, ([itemId, ids]) => droppedReplies(db, itemId, ids)),
    () => refreshedItems(ports, plan.edited, fence, now),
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
