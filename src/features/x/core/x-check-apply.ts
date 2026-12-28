import type { ComplianceResult } from "../../../core/contract/x-compliance-contract.ts";
import { removeRetiredExportFiles } from "../../../core/export-runs/export-removal.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sameLibraryOpen } from "./x-check-lease.ts";
import { goneParts, leftOutOf, passagesOf, repliesOf, rootItemsOf } from "./x-check-locate.ts";
import type { Stored } from "./x-check-locate.ts";
import { refreshedItems } from "./x-check-refresh.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import type { TimedHolding } from "./x-part-withdraw.ts";
import { withdrawnPassages } from "./x-passage-withdraw.ts";
import { droppedReplies } from "./x-reply-drop.ts";
import { inTurn } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

export type Applied = { readonly kind: "applied" } | { readonly kind: "held" };

function idsOf(
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  action: string,
): ReadonlyArray<string> {
  return [...new Set(results.flatMap((result) => (result.action === action ? [result.id] : [])))];
}

type ByItem = ReadonlyArray<readonly [number, ReadonlyArray<string>]>;

function byItem(stored: ReadonlyArray<Stored>, absent: Readonly<ReadonlySet<number>>): ByItem {
  const grouped = Map.groupBy(
    stored.filter(({ itemId }) => !absent.has(itemId)),
    ({ itemId }) => itemId,
  );

  return [...grouped].map(([itemId, rows]) => [itemId, rows.map(({ id }) => id)] as const);
}

interface Plan {
  readonly absent: ReadonlyArray<number>;
  readonly passages: ByItem;
  readonly dropped: ByItem;
  readonly edited: ReadonlyArray<number>;
  readonly editedDigested: ReadonlyArray<number>;
}

async function planned(
  db: Database,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
): Promise<Plan> {
  const deleted = idsOf(results, "delete");
  const edited = idsOf(results, "rehydrate");
  const [goneRoots, editedRoots, editedReplies, editedPassages, gone, leftOut] = await Promise.all([
    rootItemsOf(db, deleted),
    rootItemsOf(db, edited),
    repliesOf(db, edited),
    passagesOf(db, edited),
    goneParts(db, deleted),
    leftOutOf(db, edited),
  ]);
  const absent = new Set(goneRoots);
  const changed = new Set([
    ...editedRoots,
    ...[...editedReplies, ...editedPassages].map(({ itemId }) => itemId),
  ]);

  return {
    absent: [...absent],
    passages: byItem(gone.passages, absent),
    dropped: byItem(gone.replies, absent),
    edited: [...changed].filter((itemId) => !absent.has(itemId)),
    editedDigested: [...new Set(leftOut.map(({ itemId }) => itemId))].filter(
      (itemId) => !absent.has(itemId) && !changed.has(itemId),
    ),
  };
}

const REMOVAL_PASSES = 3;

function removes({ absent, passages, dropped }: Readonly<Plan>): boolean {
  return absent.length + passages.length + dropped.length > 0;
}

function removed(
  ports: Readonly<WithdrawPorts>,
  { absent, passages, dropped }: Readonly<Plan>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const inPassages = new Map(passages);
  const phases = [
    () => inTurn(absent, (itemId) => withdrawnPost(ports, itemId, "absent", now, holding)),
    () => inTurn(passages, ([itemId, ids]) => withdrawnPassages(ports, itemId, ids, now, holding)),
    () =>
      inTurn(dropped, ([itemId, ids]) =>
        droppedReplies(ports, itemId, { ids, counted: inPassages.get(itemId) ?? [] }, now, holding),
      ),
  ];

  return inTurn(phases, (phase) => phase());
}

async function removedAll(
  ports: Readonly<WithdrawPorts>,
  plan: Readonly<Plan>,
  deletions: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  holding: Readonly<TimedHolding>,
  passesLeft = REMOVAL_PASSES,
): Promise<Withdrawn> {
  if (!removes(plan)) return "withdrawn";
  if (passesLeft === 0) return "held";
  if ((await removed(ports, plan, now, holding)) === "held") return "held";

  return removedAll(
    ports,
    await planned(ports.db, deletions),
    deletions,
    now,
    holding,
    passesLeft - 1,
  );
}

async function appliedPlan(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  holding: Readonly<TimedHolding>,
  refreshes: (plan: Readonly<Plan>) => ReadonlyArray<() => Promise<Withdrawn>>,
): Promise<Applied> {
  const { db } = ports;

  if (!(await sameLibraryOpen(db, holding.lease))) return { kind: "held" };

  const plan = await planned(db, results);
  if (!(await sameLibraryOpen(db, holding.lease))) return { kind: "held" };

  const deletions = results.filter(({ action }) => action === "delete");
  const phases = [() => removedAll(ports, plan, deletions, now, holding), ...refreshes(plan)];

  if ((await inTurn(phases, (phase) => phase())) === "held") return { kind: "held" };

  if (!(await sameLibraryOpen(db, holding.lease))) return { kind: "held" };

  if (removes(plan)) {
    await removeRetiredExportFiles(ports);
  }

  return { kind: "applied" };
}

export function appliedDeletions(
  ports: Readonly<WithdrawPorts>,
  ids: ReadonlyArray<string>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Applied> {
  const deletions = ids.map((id) => ({ id, action: "delete" }));

  return appliedPlan(ports, deletions, now, holding, () => []);
}

export function appliedResults(
  ports: Readonly<WithdrawPorts>,
  results: ReadonlyArray<Readonly<ComplianceResult>>,
  now: number,
  holding: Readonly<TimedHolding>,
  downloadedAt: number,
): Promise<Applied> {
  return appliedPlan(ports, results, now, holding, ({ edited, editedDigested }) => [
    () => refreshedItems(ports, { itemIds: edited, digested: false }, now, holding, downloadedAt),
    () =>
      refreshedItems(
        ports,
        { itemIds: editedDigested, digested: true },
        now,
        holding,
        downloadedAt,
      ),
  ]);
}
