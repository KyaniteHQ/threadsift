import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { restoreHoldsLibrary } from "../../../core/kernel/restore-hold.ts";
import { loadXApi } from "./x-api-token.ts";
import { deletedWithin, plannedResults, withdrawnPlan } from "./x-check-apply.ts";
import { WITHDRAWALS_PER_INVOCATION, withdrawalsWithin } from "./x-check-budget.ts";
import type { Budget } from "./x-check-budget.ts";
import { LOOKUP_RESERVE_MS, lookedChunk } from "./x-check-chunk.ts";
import type { Chunked } from "./x-check-chunk.ts";
import { reportedEnd } from "./x-check-end.ts";
import { storedPostCount } from "./x-check-ids.ts";
import {
  answeredLookups,
  appliedLookups,
  nextLookups,
  seededLookups,
  seededRun,
} from "./x-check-lookups.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import {
  claimedRun,
  checkRow,
  endedRun,
  failedRun,
  ledgerOf,
  ownedRun,
  renewedRun,
} from "./x-check-state.ts";
import type { CheckRow, Fence } from "./x-check-state.ts";

export const MANUAL_BUDGET_MS = 20_000;

const TAKEOVER_BUDGET_MS = 45_000;

export const MANUAL_STALE_MS = 60_000;

export interface Looking {
  readonly ports: Readonly<CheckPorts>;
  readonly fence: Fence;
  readonly budget: Budget;
  readonly deadline: number;
  readonly lookup: (ids: ReadonlyArray<string>) => Promise<Chunked>;
}

async function endedManual(
  { ports, fence }: Readonly<Looking>,
  outcome: { readonly kind: "done" } | { readonly kind: "failed"; readonly reason: XCheckFailure },
): Promise<void> {
  const ended = await endedRun(ports.db, fence, Date.now(), outcome);

  if (ended === null) return;

  reportedEnd(ended);
}

export const LOOKUP_QUERIES = 15;

const SETUP_QUERIES = 6;

const TAKEOVER_QUERIES = 3;

const LOOKUP_SETUP_QUERIES = 5;

const ANSWER_WRITE = 1;

const DONE_WRITE = 1;

const SEED_WRITE = 1;

const HOLD_READ = 1;

const END_WRITE = 1;

const LIST_READ = 1;

function roomAfterLookup(budget: Budget): number {
  return withdrawalsWithin(budget, LOOKUP_QUERIES);
}

export async function nextLookup(
  db: Database,
  pending: ReadonlyArray<string>,
  budget: Budget,
): Promise<ReadonlyArray<string>> {
  const fresh = budget.withdrawals() === WITHDRAWALS_PER_INVOCATION;
  const within = await deletedWithin(db, pending, budget, roomAfterLookup);
  const alone = fresh && roomAfterLookup(budget) > 0 ? pending.slice(0, 1) : [];

  return within.length === 0 ? alone : within;
}

async function appliedAnswer(
  looking: Readonly<Looking>,
  absent: ReadonlyArray<string>,
): Promise<boolean> {
  const { ports, fence, budget } = looking;
  const deleted = absent.map((id) => ({ id, action: "delete" }));
  const plan = await plannedResults(ports.db, deleted, budget);

  if (plan === null) return false;

  const ledger = ledgerOf(ports.db, fence);
  const stepped = await withdrawnPlan(ports, ledger, plan, Date.now(), budget, DONE_WRITE);

  if (stepped.kind === "held" || stepped.rest > 0 || !budget.spend(DONE_WRITE)) return false;

  return appliedLookups(ports.db, fence);
}

async function lookedUp(looking: Readonly<Looking>, ids: ReadonlyArray<string>): Promise<void> {
  const { ports, budget } = looking;
  const renewed = await renewedRun(ports.db, looking.fence, Date.now());

  if (renewed === null) return;

  const current = { ...looking, fence: renewed.fence };
  const looked = await looking.lookup(ids);

  if (looked.kind === "failed") {
    budget.spend(END_WRITE);

    return endedManual(current, looked);
  }

  if (await answeredLookups(ports.db, current.fence, looked.chunk, looked.absent)) {
    await lookedThrough(current);
  }
}

export async function lookedThrough(looking: Readonly<Looking>): Promise<void> {
  const { ports, budget } = looking;

  if (!budget.spend(LIST_READ)) return;

  const next = await nextLookups(ports.db);

  if (next.absent.length > 0) {
    return (await appliedAnswer(looking, next.absent)) ? lookedThrough(looking) : undefined;
  }

  if (next.pending.length === 0) {
    return budget.spend(END_WRITE) ? endedManual(looking, { kind: "done" }) : undefined;
  }

  if (Date.now() + LOOKUP_RESERVE_MS > looking.deadline || !budget.spend(HOLD_READ)) return;

  if (await restoreHoldsLibrary(ports.db)) return;

  const ids = await nextLookup(ports.db, next.pending, budget);

  if (ids.length === 0 || !budget.spend(LOOKUP_SETUP_QUERIES + ANSWER_WRITE)) return;

  await lookedUp(looking, ids);
}

function paidLookup(ports: Readonly<CheckPorts>): Looking["lookup"] {
  return (ids) => lookedChunk(ports, ids);
}

export async function startedManual(
  ports: Readonly<CheckPorts>,
  now: number,
  budget: Budget,
): Promise<void> {
  const { db } = ports;

  if (!budget.spend(SETUP_QUERIES)) return;

  const { auth } = await loadXApi(ports);
  const previous = await checkRow(db, "manual");
  const ids = await storedPostCount(db);
  const resumed = previous?.state === "failed" && previous.reason === "over-limit";
  const after = resumed ? previous.cursor : null;
  const claim = {
    trigger: "manual",
    jobName: null,
    run: crypto.randomUUID(),
    now,
    stamp: now,
    ids,
    slice: "all",
    bound: null,
    reservedMicros: 0,
    reservedDay: null,
  } as const;

  if (auth.kind !== "token") {
    await failedRun(db, claim, auth.kind === "none" ? "not-configured" : "secret-missing");

    return;
  }

  const seed = { replace: !resumed || after !== null, after };

  if (!(await claimedRun(db, claim, seededLookups(db, claim, seed)))) return;

  report("x-check", { phase: "started", trigger: "manual", ids });
  await lookedThrough({
    ports,
    fence: claim,
    budget,
    deadline: now + MANUAL_BUDGET_MS,
    lookup: paidLookup(ports),
  });
}

export async function resumedManual(
  looking: Readonly<Looking>,
  cursor: string | null,
): Promise<void> {
  if (!looking.budget.spend(SEED_WRITE)) return;

  await seededRun(looking.ports.db, looking.fence, { replace: cursor !== null, after: cursor });
  await lookedThrough(looking);
}

export async function continuedManual(
  ports: Readonly<CheckPorts>,
  read: Readonly<CheckRow>,
  now: number,
  budget: Budget,
): Promise<void> {
  if (now - read.touchedAt < MANUAL_STALE_MS || !budget.spend(TAKEOVER_QUERIES)) return;

  const owned = await ownedRun(ports.db, read, now);

  if (owned === null) return;

  await resumedManual(
    {
      ports,
      fence: owned.fence,
      budget,
      deadline: now + TAKEOVER_BUDGET_MS,
      lookup: paidLookup(ports),
    },
    owned.row.cursor,
  );
}
